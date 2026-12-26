export class VoiceProviderNotConfiguredError extends Error {
  constructor() {
    super(
      "Twilio Programmable Voice credentials (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER) are not configured"
    );
    this.name = "VoiceProviderNotConfiguredError";
  }
}

export interface InitiateVoiceCallInput {
  toPhone: string;
  twimlUrl: string;
  statusCallbackUrl: string;
  idempotencyKey: string;
}

export interface InitiateVoiceCallResult {
  provider: string;
  providerCallSid: string;
  status: string;
}

export interface VoiceProvider {
  readonly name: string;
  initiateCall(input: InitiateVoiceCallInput): Promise<InitiateVoiceCallResult>;
}

export interface TwilioConfig {
  accountSid: string;
  authToken: string;
  fromPhoneNumber: string;
  fetchFn?: typeof fetch;
}

/**
 * Modular Twilio Programmable Voice provider using REST API directly.
 * Never fabricates call success when credentials are missing or API errors occur.
 */
export class TwilioVoiceProvider implements VoiceProvider {
  readonly name = "twilio";
  private readonly accountSid: string;
  private readonly authToken: string;
  private readonly fromPhoneNumber: string;
  private readonly fetchFn: typeof fetch;

  constructor(config: TwilioConfig) {
    if (
      !config.accountSid?.trim() ||
      !config.authToken?.trim() ||
      !config.fromPhoneNumber?.trim()
    ) {
      throw new VoiceProviderNotConfiguredError();
    }
    this.accountSid = config.accountSid.trim();
    this.authToken = config.authToken.trim();
    this.fromPhoneNumber = config.fromPhoneNumber.trim();
    this.fetchFn = config.fetchFn ?? fetch;
  }

  async initiateCall(
    input: InitiateVoiceCallInput
  ): Promise<InitiateVoiceCallResult> {
    const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(this.accountSid)}/Calls.json`;
    const form = new URLSearchParams();
    form.set("To", input.toPhone.startsWith("+") ? input.toPhone : `+91${input.toPhone.replace(/\D/g, "")}`);
    form.set("From", this.fromPhoneNumber);
    form.set("Url", input.twimlUrl);
    form.set("StatusCallback", input.statusCallbackUrl);
    form.set("StatusCallbackMethod", "POST");
    form.set("StatusCallbackEvent", "initiated");
    form.append("StatusCallbackEvent", "ringing");
    form.append("StatusCallbackEvent", "answered");
    form.append("StatusCallbackEvent", "completed");

    const authHeader = Buffer.from(
      `${this.accountSid}:${this.authToken}`
    ).toString("base64");

    const res = await this.fetchFn(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Basic ${authHeader}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
    });

    const rawText = await res.text();
    const json = rawText ? (JSON.parse(rawText) as { sid?: string; status?: string; message?: string }) : {};
    if (!res.ok || !json.sid) {
      throw new Error(
        json.message ?? `Twilio call initiation failed (${res.status})`
      );
    }

    return {
      provider: this.name,
      providerCallSid: json.sid,
      status: json.status ?? "queued",
    };
  }
}
