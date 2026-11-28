import * as Notifications from 'expo-notifications'
import { AndroidImportance } from 'expo-notifications'
import { Platform } from 'react-native'

// Local due-date reminders. Nothing here needs a push server or FCM: reminders are scheduled on
// the device from the circle's on-chain schedule. Must match "defaultChannel" in app.json.
export const DUE_DATE_CHANNEL = 'due-dates'

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: false,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
})

async function ensureChannel() {
  if (Platform.OS !== 'android') return
  await Notifications.setNotificationChannelAsync(DUE_DATE_CHANNEL, {
    importance: AndroidImportance.HIGH,
    name: 'Contribution due dates',
  })
}

export async function ensureReminderPermission(): Promise<boolean> {
  await ensureChannel()
  const current = await Notifications.getPermissionsAsync()
  if (current.granted) return true
  const next = await Notifications.requestPermissionsAsync()
  return next.granted
}

/** Schedules a local reminder `seconds` from now. Returns the notification id (cancel with it). */
export async function scheduleDueReminder({
  body,
  seconds,
  title,
}: {
  body: string
  seconds: number
  title: string
}): Promise<string> {
  if (!(await ensureReminderPermission())) {
    throw new Error('Notifications are turned off for Hazelnotch')
  }
  return Notifications.scheduleNotificationAsync({
    content: { body, title },
    trigger: {
      channelId: DUE_DATE_CHANNEL,
      seconds,
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
    },
  })
}

/** Schedules a reminder at an absolute date, e.g. 24h before a contribution is due. */
export async function scheduleDueReminderAt({ body, date, title }: { body: string; date: Date; title: string }) {
  if (!(await ensureReminderPermission())) {
    throw new Error('Notifications are turned off for Hazelnotch')
  }
  return Notifications.scheduleNotificationAsync({
    content: { body, title },
    trigger: { channelId: DUE_DATE_CHANNEL, date, type: Notifications.SchedulableTriggerInputTypes.DATE },
  })
}

export function cancelReminder(id: string) {
  return Notifications.cancelScheduledNotificationAsync(id)
}
