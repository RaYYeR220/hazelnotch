// Signs release builds with an upload key when HAZELNOTCH_KEYSTORE_PATH is set in the environment.
// The keystore and its passwords stay outside the repo and are read by Gradle at build time, so
// prebuild never writes a secret into android/. Without the variables, release falls back to the
// debug keystore that prebuild generates (android/app/debug.keystore, alias androiddebugkey,
// password android): fine for a hackathon sideload APK, never for a store upload.
const { withAppBuildGradle } = require('expo/config-plugins')

const ENV = 'HAZELNOTCH_KEYSTORE_PATH'

const RELEASE_CONFIG = `
        release {
            if (System.getenv('${ENV}')) {
                storeFile file(System.getenv('${ENV}'))
                storePassword System.getenv('HAZELNOTCH_KEYSTORE_PASSWORD')
                keyAlias System.getenv('HAZELNOTCH_KEY_ALIAS')
                keyPassword System.getenv('HAZELNOTCH_KEY_PASSWORD') ?: System.getenv('HAZELNOTCH_KEYSTORE_PASSWORD')
            }
        }`

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let gradle = cfg.modResults.contents
    if (gradle.includes(`System.getenv('${ENV}')`)) return cfg

    // add the release signing config next to the debug one
    gradle = gradle.replace(/(signingConfigs\s*\{\s*debug\s*\{[^}]*\})/, `$1${RELEASE_CONFIG}`)
    // point the release build type at it when the keystore is configured
    gradle = gradle.replace(
      /(release\s*\{[^{}]*?)signingConfig signingConfigs\.debug/,
      `$1signingConfig System.getenv('${ENV}') ? signingConfigs.release : signingConfigs.debug`,
    )
    if (!gradle.includes('signingConfigs.release')) {
      throw new Error('with-release-signing: could not patch android/app/build.gradle')
    }
    cfg.modResults.contents = gradle
    return cfg
  })
}
