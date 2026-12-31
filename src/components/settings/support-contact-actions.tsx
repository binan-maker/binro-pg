import * as Linking from 'expo-linking';

import {
  BINRO_SUPPORT_MAILTO_URL,
  BINRO_SUPPORT_PHONE_DISPLAY,
  BINRO_SUPPORT_TEL_URL,
  BINRO_SUPPORT_WHATSAPP_URL,
} from '@/lib/support-constants';

export async function openSupportPhoneCall(
  onError?: (message: string) => void
): Promise<boolean> {
  try {
    await Linking.openURL(BINRO_SUPPORT_TEL_URL);
    return true;
  } catch {
    onError?.(`Unable to open the dialer. Please call ${BINRO_SUPPORT_PHONE_DISPLAY}.`);
    return false;
  }
}

export async function openSupportWhatsApp(
  message?: string,
  onError?: (message: string) => void
): Promise<boolean> {
  const url = message
    ? `${BINRO_SUPPORT_WHATSAPP_URL}?text=${encodeURIComponent(message)}`
    : BINRO_SUPPORT_WHATSAPP_URL;
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    onError?.(`Unable to open WhatsApp. Message us at ${BINRO_SUPPORT_PHONE_DISPLAY}.`);
    return false;
  }
}

export async function openSupportEmail(
  onError?: (message: string) => void
): Promise<boolean> {
  try {
    await Linking.openURL(BINRO_SUPPORT_MAILTO_URL);
    return true;
  } catch {
    onError?.('Unable to open your email app. You can raise a ticket inside Help & Support.');
    return false;
  }
}
