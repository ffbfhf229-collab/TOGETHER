// Error/log safety shared by the Node server and hosted startup. Never reads files.
export function redactSecrets(value, environment = process.env) {
  let text = String(value ?? '');
  // Match both actual newlines and JSON-escaped private-key text.
  text = text.replace(/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g, '[private key redacted]');
  text = text.replace(/("private_key"\s*:\s*")((?:\\.|[^"\\])*)(")/gi, '$1[redacted]$3');
  for (const [name, secret] of Object.entries(environment)) {
    if (!name.startsWith('NEXT_PUBLIC_') && /(?:SECRET|PASSWORD|TOKEN|API_KEY|API_SECRET|PRIVATE_KEY|SERVICE_ACCOUNT_JSON|DATABASE(?:_ADMIN)?_URL|SMTP_PASS|DB_APP_PASSWORD|DOCUMENT_ENCRYPTION_KEY)/i.test(name) && typeof secret === 'string' && secret.length >= 8) {
      text = text.split(secret).join('[redacted]');
    }
  }
  text = text.replace(/AIza[0-9A-Za-z_-]{35}/g, '[API key redacted]');
  text = text.replace(/((?:postgres(?:ql)?|https?):\/\/)[^\s/@:]+:[^\s/@]+@/gi, '$1[credentials redacted]@');
  text = text.replace(/([?&](?:key|api_?key|token|(?:new|current)?password|secret|access_token|id_token|refresh_token|oobCode)=)[^&\s"']+/gi, '$1[redacted]');
  text = text.replace(/\bBearer\s+[^\s"']+/gi, 'Bearer [redacted]');
  return text;
}
