export function splitRepoFullName(fullName: string): [string, string] {
  const i = fullName.indexOf("/");
  if (i <= 0 || i === fullName.length - 1) {
    throw new Error(`invalid repo full name: ${fullName}`);
  }
  return [fullName.slice(0, i), fullName.slice(i + 1)];
}
