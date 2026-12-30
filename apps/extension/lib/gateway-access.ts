// Only diagnose a failed connection. CORS-enabled services work without an optional grant.
export async function gatewayAccess(url: string) {
  const { origin, pathname } = new URL(url);
  const address = origin + (pathname === '/' ? '' : pathname);
  const origins = [origin + '/*'];
  if (await chrome.permissions.contains({ origins })) return { origin, address, origins, needsGrant: false };

  // Without a grant, an offline server and a CORS failure both reject fetch.
  // An opaque HEAD response confirms reachability without reading any data.
  try {
    await fetch(address, { method: 'HEAD', mode: 'no-cors', credentials: 'omit', cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(3000) });
    return { origin, address, origins, needsGrant: true };
  } catch {
    return { origin, address, origins, needsGrant: false };
  }
}
