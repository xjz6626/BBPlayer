# Third-party notices

The Android YouTube Music integration uses NewPipeExtractor v0.27.1
([source](https://github.com/TeamNewPipe/NewPipeExtractor/tree/v0.27.1),
commit `6ce85c1af05bbb854bae73f8936fd9f75bb8f9e1`).
NewPipeExtractor is licensed under GPL version 3 or later; its complete license
is in [licenses/NewPipeExtractor-GPL-3.0.txt](licenses/NewPipeExtractor-GPL-3.0.txt)
and is included in the Android package assets. Dependency notices are also
available in Settings → About → Open-source licenses.

The existing BBPlayer source retains its MIT license. Distribution of Android
binaries that link NewPipeExtractor must also satisfy GPLv3, including making
the complete corresponding source and build instructions available. Those
binaries must not be represented as MIT-only. Keep this notice, the original
MIT notice, and dependency licenses when redistributing.

The integration source is in `packages/orpheus/android/src/main/java/expo/modules/orpheus/youtube/`
and `apps/mobile/src/app/youtube-music.tsx`. Native dependency versions and
build configuration are recorded in `packages/orpheus/android/build.gradle`,
`apps/mobile/expo-plugins/withYouTubeDesugaring.js` and `pnpm-lock.yaml`.
