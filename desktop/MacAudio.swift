import Foundation
import CoreAudio
import AudioToolbox

// Audio only. The private tap follows the system output without muting or rerouting it.
// stdout carries mono float PCM. No files are created. Closing stdin ends the tap.
enum CaptureError: Error { case denied, unsupported }
func check(_ status: OSStatus) throws {
    if status != noErr { throw CaptureError.denied }
}

@available(macOS 14.2, *)
func streamAudio() throws {
    let description = CATapDescription(monoGlobalTapButExcludeProcesses: [])
    description.name = "Folio meeting audio"
    description.isPrivate = true
    description.muteBehavior = .unmuted
    var tap = AudioObjectID(kAudioObjectUnknown)
    try check(AudioHardwareCreateProcessTap(description, &tap))
    defer { AudioHardwareDestroyProcessTap(tap) }
    var property = AudioObjectPropertyAddress(mSelector: kAudioTapPropertyFormat, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
    var format = AudioStreamBasicDescription()
    var size = UInt32(MemoryLayout.size(ofValue: format))
    try check(AudioObjectGetPropertyData(tap, &property, 0, nil, &size, &format))
    guard format.mFormatID == kAudioFormatLinearPCM, format.mFormatFlags & kAudioFormatFlagIsFloat != 0,
          format.mBitsPerChannel == 32, format.mChannelsPerFrame == 1, format.mSampleRate >= 8000,
          format.mSampleRate <= 192000 else { throw CaptureError.unsupported }
    let spec: [String: Any] = [
        kAudioAggregateDeviceNameKey: "Folio meeting audio",
        kAudioAggregateDeviceUIDKey: UUID().uuidString,
        kAudioAggregateDeviceIsPrivateKey: true,
        kAudioAggregateDeviceTapAutoStartKey: true,
        kAudioAggregateDeviceTapListKey: [[kAudioSubTapUIDKey: description.uuid.uuidString, kAudioSubTapDriftCompensationKey: true]]
    ]
    var device = AudioObjectID(kAudioObjectUnknown)
    try check(AudioHardwareCreateAggregateDevice(spec as CFDictionary, &device))
    defer { AudioHardwareDestroyAggregateDevice(device) }
    var procedure: AudioDeviceIOProcID?
    let queue = DispatchQueue(label: "audio.folio.local")
    try check(AudioDeviceCreateIOProcIDWithBlock(&procedure, device, queue) { _, input, _, _, _ in
        let data = input.pointee.mBuffers
        guard let bytes = data.mData, data.mNumberChannels == 1 else { return }
        var left = Int(data.mDataByteSize), position = 0
        while left > 0 {
            let sent = Darwin.write(STDOUT_FILENO, bytes.advanced(by: position), min(left,4096))
            if sent <= 0 { break }
            left -= sent
            position += sent
        }
    })
    guard let procedure else { throw CaptureError.unsupported }
    defer { AudioDeviceDestroyIOProcID(device, procedure) }
    var rate = UInt32(format.mSampleRate).littleEndian
    _ = Darwin.write(STDOUT_FILENO, &rate, 4)
    _ = fcntl(STDOUT_FILENO, F_SETFL, O_NONBLOCK)
    try check(AudioDeviceStart(device, procedure))
    defer { AudioDeviceStop(device, procedure) }
    _ = readLine()
}
guard CommandLine.arguments.dropFirst().elementsEqual(["--record-output"]) else { exit(64) }
if #available(macOS 14.2, *) {
    do { try streamAudio() } catch { exit(1) }
} else { exit(2) }
