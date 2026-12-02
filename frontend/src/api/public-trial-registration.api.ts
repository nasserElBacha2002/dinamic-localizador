import { apiClient } from "./client";
import type {
  PublicTrialRegistrationOffer,
  PublicTrialRegistrationStatus,
  PublicTrialRegistrationSubmitResult,
  PublicTrialRegistrationVerifyResult,
} from "../types/public-trial-registration";

export async function getPublicTrialRegistrationStatus(): Promise<PublicTrialRegistrationStatus> {
  const { data } = await apiClient.get<{ data: PublicTrialRegistrationStatus }>(
    "public/commercial/trial-registration",
  );
  return data.data;
}

export async function getPublicTrialRegistrationOffer(): Promise<PublicTrialRegistrationOffer> {
  const { data } = await apiClient.get<{ data: PublicTrialRegistrationOffer }>(
    "public/commercial/trial-registration/offer",
  );
  return data.data;
}

export type SubmitPublicTrialRegistrationInput = {
  registrationRequestKey: string;
  company: { name: string; defaultTimezone: string };
  owner: { name: string; email: string };
  companyWebsite?: string;
};

export async function submitPublicTrialRegistration(
  input: SubmitPublicTrialRegistrationInput,
): Promise<PublicTrialRegistrationSubmitResult> {
  const { data } = await apiClient.post<{ data: PublicTrialRegistrationSubmitResult }>(
    "public/commercial/trial-registration-requests",
    { ...input, companyWebsite: input.companyWebsite ?? "" },
  );
  return data.data;
}

export async function verifyPublicTrialRegistration(input: {
  verificationToken: string;
  registrationRequestId?: string;
  owner: { password: string; passwordConfirmation: string };
}): Promise<PublicTrialRegistrationVerifyResult> {
  const { data } = await apiClient.post<{ data: PublicTrialRegistrationVerifyResult }>(
    "public/commercial/trial-registration-requests/verify",
    input,
  );
  return data.data;
}

export async function resendPublicTrialVerification(input: {
  email: string;
  registrationRequestId?: string;
}): Promise<{ message: string }> {
  const { data } = await apiClient.post<{ data: { message: string } }>(
    "public/commercial/trial-registration-requests/resend-verification",
    input,
  );
  return data.data;
}