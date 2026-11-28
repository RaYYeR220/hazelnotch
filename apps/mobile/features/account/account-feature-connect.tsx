import React from 'react'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { SeekerConnectButton } from '@solana-mobile/seeker-connect-react-native'

export function AccountFeatureConnect() {
  const { account, connect } = useSeekerWallet()

  // Careful: seeker-connect-react-native 0.2.0 stores its props in view.tag and RN's testID setter
  // overwrites it, so a prop applied after testID (e.g. theme) crashes. Keep testID last, add no props.
  return (
    <SeekerConnectButton
      enabled={!account}
      onPress={() => connect().catch(console.warn)}
      style={{ height: 56 }}
      testID="connect-with-seeker"
    />
  )
}
