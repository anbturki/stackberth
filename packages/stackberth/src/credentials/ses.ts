import type { MailSettingsOf } from "../settings.js";
import { signedGetHeaders } from "./aws-signature.js";
import { type Checker, notChecked, refused } from "./checker.js";
import { unexpectedAnswer } from "./provider-request.js";

const UNKNOWN_KEY_ERRORS = [
  "UnrecognizedClientException",
  "InvalidClientTokenId",
];
const WRONG_SECRET_ERRORS = [
  "InvalidSignatureException",
  "SignatureDoesNotMatch",
];
// AWS looks at permissions only after it has accepted the keys.
const NO_PERMISSION_ERROR = "AccessDeniedException";

export const checkSes: Checker<MailSettingsOf<"ses">> = async (
  { region, accessKeyId, secretAccessKey },
  request,
) => {
  const provider = `Amazon SES in ${region}`;
  const url = new URL(`https://email.${region}.amazonaws.com/v2/email/account`);
  const headers = signedGetHeaders({
    url,
    region,
    service: "ses",
    accessKeyId,
    secretAccessKey,
  });
  const answer = await request(provider, url.href, { headers });
  const error = answer.headers.get("x-amzn-errortype")?.split(":")[0] ?? "";

  if (UNKNOWN_KEY_ERRORS.includes(error)) {
    return [refused("accessKeyId", "Amazon does not know this access key.")];
  }
  if (WRONG_SECRET_ERRORS.includes(error)) {
    return [
      refused(
        "secretAccessKey",
        "Amazon did not accept this secret for the access key. If it is right, check the clock of this machine.",
      ),
    ];
  }
  if (answer.status !== 200 && error !== NO_PERMISSION_ERROR) {
    throw unexpectedAnswer(provider, answer);
  }
  return [
    notChecked(
      "Whether Amazon SES lets this key send from your address. That shows with the first email.",
    ),
  ];
};
