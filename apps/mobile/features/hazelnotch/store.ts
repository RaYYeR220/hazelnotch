import AsyncStorage from '@react-native-async-storage/async-storage'
import type { DemoPlan } from './api'

// Small local memory: circles this wallet joined (a backup for the getProgramAccounts lookup), the demo
// plan of each demo circle (which bot is the "walker"), and whether the faucet already topped us up.

async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

async function writeJson(key: string, value: unknown) {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value))
  } catch {
    // storage is a convenience; the chain is the source of truth
  }
}

export async function rememberedCircles(wallet: string): Promise<string[]> {
  return readJson<string[]>(`hz:circles:${wallet}`, [])
}

export async function rememberCircle(wallet: string, circle: string) {
  const list = await rememberedCircles(wallet)
  if (!list.includes(circle)) await writeJson(`hz:circles:${wallet}`, [circle, ...list].slice(0, 50))
}

export async function demoPlan(circle: string): Promise<DemoPlan | null> {
  return readJson<DemoPlan | null>(`hz:demo:${circle}`, null)
}

export async function saveDemoPlan(plan: DemoPlan) {
  await writeJson(`hz:demo:${plan.circle}`, plan)
}

export async function faucetDone(wallet: string): Promise<boolean> {
  return (await readJson<number>(`hz:faucet:${wallet}`, 0)) > 0
}

export async function markFaucetDone(wallet: string) {
  await writeJson(`hz:faucet:${wallet}`, Date.now())
}
