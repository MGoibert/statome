/** Petit client de test qui appelle `handleApiRequest` comme le ferait worker.js. */
import { handleApiRequest } from "../../api/index.js";
import { TEST_CONN } from "./fake-neon.js";

export const TEST_ENV = {
  DATABASE_URL: TEST_CONN,
  JWT_SECRET: "test-secret-0123456789abcdef0123456789abcdef",
  SETUP_TOKEN: "setup-token-for-tests"
};

export function makeClient(env = TEST_ENV) {
  let token = "";
  let ip = "10.0.0.1";
  const call = async (action, body = {}, opts = {}) => {
    const headers = { "cf-connecting-ip": opts.ip || ip };
    const t = opts.token !== undefined ? opts.token : token;
    if (t) headers.authorization = `Bearer ${t}`;
    const res = await handleApiRequest({ query: { action }, headers, body: { action, ...body }, env, ctx: null });
    return { status: res.status || 200, ...res.data };
  };
  return {
    call,
    setToken: (t) => { token = t; },
    getToken: () => token,
    setIp: (v) => { ip = v; },
    /** Crée le propriétaire puis garde son token. */
    async setupOwner(email = "owner@test.fr", password = "Motdepasse-solide-1") {
      const r = await call("auth_setup", { email, password, display_name: "Owner", setup_token: env.SETUP_TOKEN });
      token = r.token;
      return r;
    }
  };
}
