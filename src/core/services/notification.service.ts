import type { AppNotification, ID } from "../domain/types";
import { TenantCrudService } from "./base.service";

/** In-app notifications (the bell). Email/SMS/push can subscribe to the same calls later. */
export class NotificationService extends TenantCrudService<AppNotification> {
  protected readonly entityName = "Notification";

  async send(userIds: ID[], n: Pick<AppNotification, "title" | "body" | "kind" | "link">) {
    const unique = [...new Set(userIds)];
    for (const userId of unique) await this.create({ ...n, userId, read: false });
    return unique.length;
  }

  forUser(userId: ID) {
    return this.list({ where: { userId }, orderBy: { field: "createdAt", direction: "desc" }, limit: 30 });
  }

  async markRead(id: ID) {
    await this.update(id, { read: true });
  }

  async markAllRead(userId: ID) {
    const unread = await this.list({ where: { userId, read: false } });
    for (const n of unread) await this.update(n.id, { read: true });
  }
}
