export type Fast2SmsTemplatePurpose =
  | 'SERVICE_REQUEST'
  | 'LOGIN_OTP'
  | 'ACCOUNT_REGISTRATION'
  | 'PASSWORD_CHANGED'
  | 'TASK_COMPLETED'
  | 'PAYMENT_RECEIVED'
  | 'PORTAL_LOGIN_OTP';

export const FAST2SMS_TEMPLATE_PURPOSES: ReadonlyArray<{
  key: Fast2SmsTemplatePurpose;
  label: string;
}> = [
  { key: 'SERVICE_REQUEST', label: 'Service Request Registration' },
  { key: 'LOGIN_OTP', label: 'Login OTP Verification' },
  { key: 'ACCOUNT_REGISTRATION', label: 'Account Registration / User ID' },
  { key: 'PASSWORD_CHANGED', label: 'Password Change Notification' },
  { key: 'TASK_COMPLETED', label: 'Task Completion Notice' },
  { key: 'PAYMENT_RECEIVED', label: 'Payment Received Confirmation' },
  { key: 'PORTAL_LOGIN_OTP', label: 'Portal Login OTP' },
];

export interface DefaultFast2SmsGatewayConfig {
  apiKey: string;
  route: 'dlt' | 'dlt_manual' | 'otp' | 'q';
  senderId: string;
  templateId: string;
  templates: Record<Fast2SmsTemplatePurpose, string>;
}

/**
 * Legacy sealed credential fallback has been intentionally removed.
 * Fast2SMS credentials must be configured via server environment variables
 * (FAST2SMS_API_KEY, FAST2SMS_SENDER_ID, FAST2SMS_TEMPLATE_ID) or encrypted
 * Master Settings -> API Integrations in Firestore.
 */
export function getDefaultFast2SmsGatewayConfig(): DefaultFast2SmsGatewayConfig | null {
  return null;
}
