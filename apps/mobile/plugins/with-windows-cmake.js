// Windows only. With the new architecture, native modules compile sources that live outside their own
// CMake source dir, so CMake mangles the absolute source path into the object path:
//   node_modules/<pkg>/android/.cxx/<cfg>/<hash>/<abi>/CMakeFiles/<lib>.dir/C_/Users/.../node_modules/<pkg>/cpp/...
// From this repo's path that passes the 248/260-char Win32 limit, and the ninja 1.10 that ships with
// AGP's default CMake 3.22.1 is not long-path aware ("ninja: error: mkdir(...): No such file or directory").
// CMake 4.x from the SDK ships ninja 1.12 with the longPathAware manifest (LongPathsEnabled=1 must be set
// in the registry, which it is on this machine). This points AGP at the newest SDK CMake >= 4 through
// android/local.properties `cmake.dir`, so the fix survives `expo prebuild --clean`.
const fs = require('fs')
const path = require('path')
const { withDangerousMod } = require('expo/config-plugins')

function sdkDir() {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk'),
  ]
  return candidates.find((dir) => dir && fs.existsSync(dir))
}

function newestCmake(sdk) {
  const root = path.join(sdk, 'cmake')
  if (!fs.existsSync(root)) return null
  const versions = fs
    .readdirSync(root)
    .filter((name) => /^\d+\.\d+\.\d+$/.test(name) && Number(name.split('.')[0]) >= 4)
    .sort((a, b) => {
      const [x, y] = [a.split('.').map(Number), b.split('.').map(Number)]
      return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
    })
  const version = versions.at(-1)
  return version ? path.join(root, version) : null
}

module.exports = function withWindowsCmake(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      if (process.platform !== 'win32') return cfg
      const sdk = sdkDir()
      const cmake = sdk && newestCmake(sdk)
      if (!cmake) {
        console.warn(
          '[with-windows-cmake] no SDK CMake >= 4 found; install one with ' +
            '`sdkmanager "cmake;4.1.2"` or native builds may hit the Windows path limit',
        )
        return cfg
      }
      const file = path.join(cfg.modRequest.platformProjectRoot, 'local.properties')
      const lines = fs.existsSync(file)
        ? fs
            .readFileSync(file, 'utf8')
            .split(/\r?\n/)
            .filter((line) => line && !line.startsWith('cmake.dir='))
        : []
      lines.push(`cmake.dir=${cmake.replace(/\\/g, '/')}`)
      fs.writeFileSync(file, lines.join('\n') + '\n')
      return cfg
    },
  ])
}
