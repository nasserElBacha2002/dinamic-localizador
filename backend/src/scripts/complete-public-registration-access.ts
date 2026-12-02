import { connectDatabase } from "../database/connection";
import { publicCompanyRegistrationAccessService } from "../services/companies/public-company-registration-access.service";

const email = process.argv[2];
const password = process.argv[3];
const registrationRequestId = process.argv[4];

if (!email || !password) {
  console.error(
    "Usage: tsx --import ./src/test-helpers/preload-test-env.ts src/scripts/complete-public-registration-access.ts <email> <password> [registrationRequestId]",
  );
  process.exit(1);
}

void (async () => {
  await connectDatabase();
  const result = await publicCompanyRegistrationAccessService.completeAccessSetup({
    email,
    password,
    passwordConfirmation: password,
    registrationRequestId,
  });
  console.log(JSON.stringify(result, null, 2));
})().catch((error) => {
  console.error(error);
  process.exit(1);
});