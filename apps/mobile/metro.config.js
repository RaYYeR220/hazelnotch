const { getDefaultConfig } = require('expo/metro-config')
const path = require('path')

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname)

// The shared SDK lives in packages/sdk and is linked with `file:`. Watch it, and resolve the SDK's
// package imports (@solana/kit, @solana-program/*) from this app's node_modules so every library
// shares one copy of @solana/kit. The SDK's own relative imports resolve normally.
const sdkRoot = path.resolve(__dirname, '../../packages/sdk')
const appEntry = path.join(__dirname, 'index.js')
config.watchFolders = [...(config.watchFolders ?? []), sdkRoot]
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')]
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const fromSdk = context.originModulePath.startsWith(sdkRoot + path.sep)
  if (fromSdk && !moduleName.startsWith('.') && !path.isAbsolute(moduleName)) {
    return context.resolveRequest({ ...context, originModulePath: appEntry }, moduleName, platform)
  }
  return context.resolveRequest(context, moduleName, platform)
}

// Cache transforms per project; the machine-wide Metro cache can serve stale transforms from other projects.
config.cacheStores = ({ FileStore }) => [
  new FileStore({ root: path.join(__dirname, 'node_modules', '.cache', 'metro') }),
]

module.exports = config
