// The website keeps the active role in Clerk unsafeMetadata.role (nav.js). Career specialists and professors share one role.
export type Role = 'student' | 'employer' | 'specialist';
export function roleOf(md: Record<string, unknown> | undefined | null): Role {
  const r = String(md?.role || '');
  if (r === 'employer') return 'employer';
  if (r && r !== 'student') return 'specialist';
  return 'student';
}
export const ROLE_LABEL: Record<Role, string> = { student: 'Student', employer: 'Employer', specialist: 'Career specialist' };
