import { api } from './client';

/** Spec 056: espejo de `GET /users/me/activity`. */
export interface ActivityEvent {
  id: string;
  action: string;
  ipAddress: string | null;
  createdAt: string;
}

export interface ActivityPage {
  events: ActivityEvent[];
  hasMore: boolean;
}

export function listActivity(before?: string): Promise<ActivityPage> {
  return api.get<ActivityPage>(before ? `/users/me/activity?before=${encodeURIComponent(before)}` : '/users/me/activity');
}
