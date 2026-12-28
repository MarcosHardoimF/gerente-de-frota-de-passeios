// Prints a new private key for push notifications. Changing it later means every device must turn alerts on again.
const k = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
const { kty, crv, x, y, d } = await crypto.subtle.exportKey("jwk", k.privateKey);
process.stdout.write(JSON.stringify({ kty, crv, x, y, d }));
