/* e2e/fakeSupabase.ts
 * キー操作のテスト（e2e）だけで使う、仮の Supabase。vite.e2e.config.ts で src/lib/supabaseClient と差し替える。
 * 通信はせず、ログイン済みの利用者 1 人と、課題 2 件だけを持つ。時間割の授業は、テストが window.__e2eTimetable に
 * 入れたときだけ返す（ふだんは空）。
 * 書き込み（insert・update・upsert・delete）は window.__writes に残し、テストから確かめる。
 */
type Row = Record<string, unknown>;
type Write = { table: string; op: string; payload?: unknown };

const user = { id: 'u1', email: 'e2e@example.com', user_metadata: { lms_username: 'e2e', full_name: 'テスト 太郎' } };
const session = { user, access_token: 'e2e', refresh_token: 'e2e', expires_in: 3600, token_type: 'bearer' };

const assignments: Row[] = [
  { id: 1, name: '数学のレポート', deadline: '2099-01-10T10:00:00+09:00', done: false, classification: 'private', user_id: 'u1', subject_name: null, url: null },
  { id: 2, name: '英語の課題', deadline: '2099-01-20T10:00:00+09:00', done: false, classification: 'private', user_id: 'u1', subject_name: null, url: null },
];

const w = window as unknown as { __writes: Write[] };
w.__writes = [];

/** supabase.from(...) のように、つなげて呼べて、最後に await できるもの */
function query(table: string, data: unknown = []) {
  const result = { data, error: null, count: Array.isArray(data) ? data.length : 0 };
  const builder: Record<string, unknown> = {};
  const self = new Proxy(builder, {
    get(_t, prop: string) {
      if (prop === 'then') return (ok: (v: unknown) => unknown, ng?: (e: unknown) => unknown) => Promise.resolve(result).then(ok, ng);
      if (prop === 'single' || prop === 'maybeSingle') return () => Promise.resolve({ data: null, error: null });
      if (['insert', 'update', 'upsert', 'delete'].includes(prop)) {
        return (payload?: unknown) => {
          w.__writes.push({ table, op: prop, payload });
          return self;
        };
      }
      return () => self;
    },
  });
  return self;
}

export const supabase = {
  auth: {
    getSession: async () => ({ data: { session }, error: null }),
    getUser: async () => ({ data: { user }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signOut: async () => ({ error: null }),
    setSession: async () => ({ data: { session }, error: null }),
  },
  from: (table: string) => query(table),
  rpc: (name: string) => query(name, name === 'get_user_assignments'
    ? assignments
    : name === 'get_effective_timetable' ? ((window as unknown as { __e2eTimetable?: Row[] }).__e2eTimetable ?? []) : []),
  functions: { invoke: async () => ({ data: null, error: null }) },
  storage: { from: () => ({ ...query('storage'), getPublicUrl: () => ({ data: { publicUrl: '' } }) }) },
  channel: () => query('channel'),
  removeChannel: () => {},
};
