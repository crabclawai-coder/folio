# Build a Folio update patch

For release maintainers on Apple silicon with the Xcode command line tools and Python 3.11 or newer. Run from the repository root with a built checkout, both official Mac ZIPs and their independently checked SHA-256 digests. Never use a private or customised app bundle as input.

```sh
mkdir -p build/patch
python3 scripts/patch/build.py "$OLD_ZIP" "$OLD_SHA" "$NEW_ZIP" "$NEW_SHA" build/patch
ditto -x -k "$OLD_ZIP" build/patch/before
ditto -x -k "$NEW_ZIP" build/patch/after
python3 -B scripts/patch/test.py build/patch/Folio-Patch-*.zip build/patch/before/Folio.app build/patch/after/Folio.app
```

Use a fresh output folder for each build. For the 1.14.0 to 1.16.0 patch the input SHA-256 digests are `6d25c176beda3fc32f5cdf398d343fc92526c16bda75693412b62bd729c0994b` and `11e525de2869d5c4e897f4f139e898066085de120974cbf988dbf15a52493734`, respectively.

The builder verifies both releases, indexes directories, symbolic links and file hashes, and stores changed 16 KiB blocks. It rejects removed paths and changed link structures. Use the full app for incompatible builds. Compare download sizes before publishing. The patch app is ad hoc signed. It is offline, has no privilege helper and cannot replace the installed app on its own. Its embedded checks detect corruption. Obtain the installer and release inputs from a trusted source.

The test compiles a separate command-line harness for the patch engine, uses the archived payload and checks the original, backup, updated bundle, signatures and first launch. Test the Mac interface and Finder replacement on a disposable copy too. Publish the patch ZIP and its checksum beside the matching full release. No update discovery runs in the background.

## Signed in-app updates from 1.17

Build the public app and the previous-to-current patches first. In a separate release folder keep the public ZIPs, their checksums and the generated manifest. With the public checkout at the release version, run `node scripts/sign-release.mjs <release-folder> <plain-text-notes>`. Set `FOLIO_SIGNING_KEY` to the protected Ed25519 private key path outside the checkout. Never commit or upload that key. The release key must correspond to `desktop/release-key.json`. Fork maintainers should replace that verification key and the release repository URL before distribution.

Upload `folio-updates.json` alongside the full app, matching patches and checksums on the stable release. Keep the artifact names unchanged. Verify the published update check from the packaged app. A mismatched release key or modified download fails verification. Changing the signing key requires a trusted transition for older builds.
