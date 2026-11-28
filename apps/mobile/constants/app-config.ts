import { DappIdentity } from '@solana-mobile/seeker-connect-react-native'
import { address } from '@solana/kit'
import {
  createSolanaDevnet,
  createSolanaLocalnet,
  createSolanaTestnet,
  SolanaCluster,
} from '@wallet-ui/react-native-kit'

// EXPO_PUBLIC_* values are inlined into the JS bundle at build time (set them in the shell or in .env).
// The default is the production web app. For a local `next dev` from the Android emulator use
// EXPO_PUBLIC_API_URL=http://10.0.2.2:3105 (cleartext HTTP also needs android:usesCleartextTraffic).
const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'https://hazelnotch.vercel.app').replace(/\/+$/, '')
const RPC_URL = process.env.EXPO_PUBLIC_RPC_URL ?? 'https://rpc.magicblock.app/devnet'

export class AppConfig {
  // Shown by the wallet on connect; the deployed web app.
  static identity: DappIdentity = { name: 'Hazelnotch', uri: 'https://hazelnotch.vercel.app' }
  static networks: SolanaCluster[] = [
    createSolanaDevnet({ url: RPC_URL }),
    createSolanaLocalnet({ url: 'http://localhost:8899' }),
    createSolanaTestnet({ url: 'https://api.testnet.solana.com' }),
  ]
  static apiUrl = API_URL
  static rpcUrl = RPC_URL
}

/** Devnet deployment (deployments/devnet.json). */
export const Deployment = {
  program: address('FrWB9jjBG8oyi2ksqy2vaGmGHGRKkysszZZrHMM21eY9'),
  config: address('DLhVbDseknLoV3VCsof8vP8XxEmm3hS2nhvDTK4mgTF8'),
  attester: address('3Knmim1HRmFFqBVWVLcSPxesvQz4VQcdxqN2cif3JK3j'),
  sasCredential: address('n1EY7QHa3FpVNhLHZnw5byBjXp96H1suWLVrgs9kBCF'),
  sasSchema: address('9azNjD2yzdzevpGmYkhKHc62nYrJANR5JbVYoUoNyJX8'),
  testUsdMint: address('4GEbkGqGpwvKWZMCdv7WnvoFyqhPR7hAGea21TwtYZrH'),
} as const

export const explorer = {
  address: (a: string) => `https://explorer.solana.com/address/${a}?cluster=devnet`,
  tx: (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`,
}

/** The circle link a QR code carries. expo-router opens it as the /circle/[id] route. */
export const circleLink = (circle: string) => `hazelnotch://circle/${circle}`
