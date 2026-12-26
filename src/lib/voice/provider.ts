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
    const toE164 = input.toPhone.startsWith("+")
      ? input.toPhone
      : `+91${input.toPhone.replace(/\D/g, "")}`;

    const authHeader = Buffer.from(
      `${this.accountSid}:${this.authToken}`
    ).toString("base64");

    const attempts: Array<() => URLSearchParams> = [
      () => {
        const f = new URLSearchParams();
        f.set("To", toE164);
        f.set("From", this.fromPhoneNumber);
        f.set("Url", input.twimlUrl);
        f.set("StatusCallback", input.statusCallbackUrl);
        f.set("StatusCallbackMethod", "POST");
        f.set("StatusCallbackEvent", "initiated");
        f.append("StatusCallbackEvent", "ringing");
        f.append("StatusCallbackEvent", "answered");
        f.append("StatusCallbackEvent", "completed");
        return f;
      },
      () => {
        const f = new URLSearchParams();
        f.set("To", toE164);
        f.set("From", this.fromPhoneNumber);
        f.set("Url", input.twimlUrl);
        f.set("StatusCallback", input.statusCallbackUrl);
        f.set("StatusCallbackMethod", "POST");
        return f;
      },
      () => {
        const f = new URLSearchParams();
        f.set("To", toE164);
        f.set("From", this.fromPhoneNumber);
        f.set("Url", input.twimlUrl);
        return f;
      },
    ];

    let lastErr = "Twilio call initiation failed";
    for (let i = 0; i < attempts.length; i++) {
      const form = attempts[i]!();
      const res = await this.fetchFn(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Basic ${authHeader}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: form.toString(),
      });

      const rawText = await res.text();
      const json = rawText
        ? (JSON.parse(rawText) as { sid?: string; status?: string; message?: string })
        : {};

      if (res.ok && json.sid) {
        return {
          provider: this.name,
          providerCallSid: json.sid,
          status: json.status ?? "queued",
        };
      }

      lastErr = json.message ?? `Twilio call initiation failed (${res.status})`;
      const isTrialParamLimit =
        res.status === 400 && /trial accounts|disallowed parameters/i.test(lastErr);
      if (!isTrialParamLimit || i === attempts.length - 1) {
        throw new Error(lastErr);
      }
    }

    throw new Error(lastErr);
  }
}
