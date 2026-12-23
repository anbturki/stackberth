// The k8s SDK sets no default timeout, so an unreachable apiserver (cluster
// destroyed, SG closed, instance stopped) leaves a request hanging for minutes
// and pegs whatever UI is waiting on it. Every apiserver call made on a
// request path must be bounded.
//
// 6s covers a healthy in-tailnet apiserver with margin. It lives here rather
// than beside any one caller so every bounded read shares it without importing
// a service (which cycles back through host-cluster.service).
export const APISERVER_TIMEOUT_MS = 6_000;

export function withTimeout<T>(
  p: Promise<T>,
  ms: number,
  label: string,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(
      () => reject(new Error(`${label} timed out after ${ms}ms`)),
      ms,
    );
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}
