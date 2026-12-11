export function canonicalSchoolUrl(origin: string, subdomain: string) {
  return new URL(`/s/${subdomain}`, origin).toString();
}
