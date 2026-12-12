export type OtpDeliveryChannel = 'sms' | 'whatsapp';

export interface OtpDeliveryPresentation {
  channel: OtpDeliveryChannel;
  /**
   * Prefix displayed right before the masked/formatted phone number.
   * Matches Reference Image 2 when WhatsApp OTP is actually configured,
   * and uses accurate SMS wording when SMS is configured.
   */
  sentMessagePrefix: string;
  helperSubtitle: string;
  autoCompleteHint: 'sms-otp' | 'off';
  textContentTypeHint: 'oneTimeCode' | 'none';
}

/**
 * Resolves the configured Supabase Auth phone OTP channel using static env access
 * so Expo Metro inlines EXPO_PUBLIC_AUTH_OTP_CHANNEL cleanly.
 *
 * Strictly defaults to `'sms'` unless `'whatsapp'` is explicitly configured,
 * ensuring the UI never falsely claims a WhatsApp message was sent when SMS
 * is the active provider channel.
 */
export function resolveOtpDeliveryChannel(
  override?: string | null
): OtpDeliveryChannel {
  const rawValue =
    override !== undefined
      ? override
      : typeof process !== 'undefined'
        ? process.env.EXPO_PUBLIC_AUTH_OTP_CHANNEL
        : undefined;

  const normalized = typeof rawValue === 'string' ? rawValue.trim().toLowerCase() : '';
  return normalized === 'whatsapp' ? 'whatsapp' : 'sms';
}

export function getOtpDeliveryPresentation(
  channel: OtpDeliveryChannel
): OtpDeliveryPresentation {
  if (channel === 'whatsapp') {
    return {
      channel: 'whatsapp',
      sentMessagePrefix:
        "We've sent a WhatsApp message with an activation code to your phone",
      helperSubtitle:
        'Check your WhatsApp messages and enter the 6-digit code below.',
      autoCompleteHint: 'off',
      textContentTypeHint: 'oneTimeCode',
    };
  }

  return {
    channel: 'sms',
    sentMessagePrefix: "We've sent an SMS with a verification code to your phone",
    helperSubtitle: 'Enter the 6-digit SMS verification code below.',
    autoCompleteHint: 'sms-otp',
    textContentTypeHint: 'oneTimeCode',
  };
}
