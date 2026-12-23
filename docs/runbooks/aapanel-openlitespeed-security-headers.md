# aaPanel + OpenLiteSpeed security headers (untested)

Use when **OpenLiteSpeed** terminates TLS in front of Docker (`127.0.0.1:3000` / `:4000`), per PRODUCT-SPEC single-VPS demo. Applications already send baseline headers (Nest `security-headers.ts`, Next `poweredByHeader: false`); OLS should **not** strip them and may add defense-in-depth.

## Goals (plain language)

- **Clickjacking**: stop other sites embedding your login pages in invisible frames.
- **MIME sniffing**: stop browsers guessing file types in ways that enable script execution.
- **HTTPS**: tell browsers to use HTTPS on return visits (only when TLS is correctly configured).

## Recommended headers (site level)

| Header | Example value | Notes |
|--------|----------------|-------|
| `X-Frame-Options` | `DENY` | Or `SAMEORIGIN` if you embed school UI in iframes (not typical). |
| `X-Content-Type-Options` | `nosniff` | Pairs with app middleware. |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | Limits leakage of URLs on cross-site navigation. |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` | Tighten if product does not need sensors. |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` | **Only** when HTTPS works for all listed hosts (apex + `*.myskolos.com`). |

Optional (tune after smoke test — can break inline scripts):

- `Content-Security-Policy`: start report-only in staging; production demo may use a minimal policy from `next.config.ts` headers first.

## aaPanel / OLS steps (operator)

1. **Website** → select `myskolos.com` (and repeat for school vhosts or wildcard vhost).
2. **Config** → **Rewrite** or **Headers** (OLS version-dependent):
   - Add outbound response headers above for `location /` reverse-proxy targets to `127.0.0.1:3000` (marketing/web) and API paths to `127.0.0.1:4000` if split by context.
3. **Hide server tokens**: disable or blank `Server` banner in OLS global tuning if exposed externally.
4. **Smoke test** (from laptop):

   ```bash
   curl -sI https://myskolos.com/ | tr -d '\r' | grep -iE 'x-frame|x-content|strict-transport|referrer'
   curl -sI https://demo-a.myskolos.com/login | tr -d '\r' | grep -iE 'x-frame|x-content'
   ```

5. Record results in handbook evidence when first applied on VPS.

## Do not

- Do not disable ClamAV or file scanning to “fix” header issues.
- Do not proxy tenant API on a shared origin in ways that weaken host-only session cookies (see handbook OD-07).

## Related

- `docs/runbooks/single-vps-demo-deploy.md`
- `apps/api/src/security-headers.ts`
- `apps/web/next.config.ts` (`headers()`)