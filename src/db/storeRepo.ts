import { asc, eq, inArray } from 'drizzle-orm';
import { db } from './index.ts';
import {
  auditLogs,
  customers,
  escalations,
  orders,
  products,
  replyLogs,
  shopProfiles,
  teamMembers,
  users,
  workspaces,
} from './schema.ts';
import type {
  AuditLogEntry,
  CustomerProfile,
  Escalation,
  InventoryConfig,
  Order,
  PhoneBridgeConfig,
  Product,
  ProfitLossConfig,
  ReplyLog,
  ReplyStats,
  StoreSettings,
  TeamMember,
  UserRole,
  WholesaleConfig,
  WorkspaceSummary,
} from '../types.ts';

const MAIN_SHOP_KEY = 'main-shop';

export interface PersistedStorePayload {
  products: Product[];
  settings: StoreSettings;
  logs: ReplyLog[];
  orders: Order[];
  escalations: Escalation[];
  customers: Record<string, CustomerProfile>;
  orderCounter: number;
  phoneBridge: PhoneBridgeConfig;
  teamMembers: TeamMember[];
  workspaces: WorkspaceSummary[];
  replyStats: ReplyStats;
  metaCloud: Record<string, unknown>;
  integrations: Record<string, unknown>;
  deletedProductIds: string[];
  deletedOrderIds: string[];
  wholesaleConfig: WholesaleConfig;
  inventoryConfig: InventoryConfig;
  financeConfig: ProfitLossConfig;
  auditLogs: AuditLogEntry[];
  ownerUid: string;
}

export interface LoadedDbStore {
  exists: boolean;
  revision: number;
  payload: Partial<PersistedStorePayload>;
}

interface SyncDigestCache {
  profileDigest: string;
  workspaces: Map<string, string>;
  teamMembers: Map<string, string>;
  products: Map<string, string>;
  orders: Map<string, string>;
  customers: Map<string, string>;
  escalations: Map<string, string>;
  replyLogs: Map<string, string>;
  auditLogs: Map<string, string>;
}

const syncCache: SyncDigestCache = {
  profileDigest: '',
  workspaces: new Map(),
  teamMembers: new Map(),
  products: new Map(),
  orders: new Map(),
  customers: new Map(),
  escalations: new Map(),
  replyLogs: new Map(),
  auditLogs: new Map(),
};

function chunkArray<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

export async function upsertAuthUser(
  uid: string,
  email: string,
  displayName: string,
  role: UserRole
) {
  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email: email.toLowerCase(),
        displayName,
        role,
        lastLoginAt: new Date(),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: email.toLowerCase(),
          displayName,
          role,
          lastLoginAt: new Date(),
        },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function loadStoreFromPostgres(): Promise<LoadedDbStore> {
  try {
    const [profileRow] = await db
      .select()
      .from(shopProfiles)
      .where(eq(shopProfiles.shopKey, MAIN_SHOP_KEY))
      .limit(1);

    if (!profileRow) {
      return { exists: false, revision: 1, payload: {} };
    }

    const [
      wsRows,
      memberRows,
      productRows,
      orderRows,
      customerRows,
      escRows,
      logRows,
      auditRows,
    ] = await Promise.all([
      db.select().from(workspaces).orderBy(asc(workspaces.sortOrder)),
      db.select().from(teamMembers).orderBy(asc(teamMembers.sortOrder)),
      db.select().from(products).orderBy(asc(products.sortOrder)),
      db.select().from(orders).orderBy(asc(orders.sortOrder)),
      db.select().from(customers),
      db.select().from(escalations).orderBy(asc(escalations.sortOrder)),
      db.select().from(replyLogs).orderBy(asc(replyLogs.sortOrder)),
      db.select().from(auditLogs).orderBy(asc(auditLogs.sortOrder)),
    ]);

    const loadedWorkspaces: WorkspaceSummary[] = wsRows.map((r) => r.data);
    const loadedMembers: TeamMember[] = memberRows.map((r) => ({
      email: r.email,
      displayName: r.displayName,
      role: (r.role as UserRole) || 'moderator',
      active: r.active,
      addedBy: r.addedBy,
      createdAt: r.createdAt,
    }));
    const loadedProducts: Product[] = productRows.map((r) => r.data);
    const loadedOrders: Order[] = orderRows.map((r) => r.data);
    const loadedCustomers: Record<string, CustomerProfile> = {};
    for (const row of customerRows) {
      loadedCustomers[row.key] = row.data;
    }
    const loadedEsc: Escalation[] = escRows.map((r) => r.data);
    const loadedLogs: ReplyLog[] = logRows.map((r) => r.data);
    const loadedAudit: AuditLogEntry[] = auditRows.map((r) => ({
      id: r.id,
      timestamp: r.timestamp,
      area: r.area as AuditLogEntry['area'],
      action: r.action,
      actorEmail: r.actorEmail,
      actorRole: (r.actorRole as UserRole) || 'owner',
      summary: r.summary,
      ...(r.beforeSummary ? { beforeSummary: r.beforeSummary } : {}),
      ...(r.afterSummary ? { afterSummary: r.afterSummary } : {}),
    }));

    // Warm sync cache so first edit only writes changed rows
    syncCache.profileDigest = JSON.stringify({
      ownerUid: profileRow.ownerUid,
      orderCounter: profileRow.orderCounter,
      settings: profileRow.settings,
      phoneBridge: profileRow.phoneBridge,
      replyStats: profileRow.replyStats,
      metaCloud: profileRow.metaCloud,
      integrations: profileRow.integrations,
      wholesaleConfig: profileRow.wholesaleConfig,
      inventoryConfig: profileRow.inventoryConfig,
      financeConfig: profileRow.financeConfig,
      deletedProductIds: profileRow.deletedProductIds,
      deletedOrderIds: profileRow.deletedOrderIds,
    });
    syncCache.workspaces = new Map(wsRows.map((r) => [r.id, JSON.stringify({ sortOrder: r.sortOrder, data: r.data })]));
    syncCache.teamMembers = new Map(
      memberRows.map((r, idx) => [
        r.email,
        JSON.stringify({
          displayName: r.displayName,
          role: r.role,
          active: r.active,
          addedBy: r.addedBy,
          createdAt: r.createdAt,
          sortOrder: idx,
        }),
      ])
    );
    syncCache.products = new Map(productRows.map((r) => [r.id, JSON.stringify({ sortOrder: r.sortOrder, data: r.data })]));
    syncCache.orders = new Map(orderRows.map((r) => [r.id, JSON.stringify({ sortOrder: r.sortOrder, data: r.data })]));
    syncCache.customers = new Map(customerRows.map((r) => [r.key, JSON.stringify(r.data)]));
    syncCache.escalations = new Map(escRows.map((r) => [r.id, JSON.stringify({ sortOrder: r.sortOrder, data: r.data })]));
    syncCache.replyLogs = new Map(logRows.map((r) => [r.id, JSON.stringify({ sortOrder: r.sortOrder, data: r.data })]));
    syncCache.auditLogs = new Map(
      auditRows.map((r, idx) => [
        r.id,
        JSON.stringify({
          timestamp: r.timestamp,
          area: r.area,
          action: r.action,
          actorEmail: r.actorEmail,
          actorRole: r.actorRole,
          summary: r.summary,
          beforeSummary: r.beforeSummary || null,
          afterSummary: r.afterSummary || null,
          sortOrder: idx,
        }),
      ])
    );

    return {
      exists: true,
      revision: Math.max(1, Number(profileRow.revision) || 1),
      payload: {
        ownerUid: profileRow.ownerUid,
        orderCounter: profileRow.orderCounter,
        settings: profileRow.settings,
        phoneBridge: profileRow.phoneBridge,
        replyStats: profileRow.replyStats,
        metaCloud: profileRow.metaCloud,
        integrations: profileRow.integrations,
        wholesaleConfig: profileRow.wholesaleConfig,
        inventoryConfig: profileRow.inventoryConfig,
        financeConfig: profileRow.financeConfig,
        deletedProductIds: profileRow.deletedProductIds,
        deletedOrderIds: profileRow.deletedOrderIds,
        workspaces: loadedWorkspaces,
        teamMembers: loadedMembers,
        products: loadedProducts,
        orders: loadedOrders,
        customers: loadedCustomers,
        escalations: loadedEsc,
        logs: loadedLogs,
        auditLogs: loadedAudit,
      },
    };
  } catch (error) {
    console.error('Database store load failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function persistStoreToPostgres(
  snapshot: PersistedStorePayload,
  revision: number
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      const profileCore = {
        ownerUid: snapshot.ownerUid || '',
        orderCounter: snapshot.orderCounter,
        settings: snapshot.settings,
        phoneBridge: snapshot.phoneBridge,
        replyStats: snapshot.replyStats,
        metaCloud: snapshot.metaCloud,
        integrations: snapshot.integrations,
        wholesaleConfig: snapshot.wholesaleConfig,
        inventoryConfig: snapshot.inventoryConfig,
        financeConfig: snapshot.financeConfig,
        deletedProductIds: snapshot.deletedProductIds,
        deletedOrderIds: snapshot.deletedOrderIds,
      };
      const profileDigest = JSON.stringify(profileCore);
      if (profileDigest !== syncCache.profileDigest) {
        await tx
          .insert(shopProfiles)
          .values({
            shopKey: MAIN_SHOP_KEY,
            revision,
            ...profileCore,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: shopProfiles.shopKey,
            set: {
              revision,
              ...profileCore,
              updatedAt: new Date(),
            },
          });
        syncCache.profileDigest = profileDigest;
      } else {
        await tx
          .update(shopProfiles)
          .set({ revision, updatedAt: new Date() })
          .where(eq(shopProfiles.shopKey, MAIN_SHOP_KEY));
      }

      // 1. Workspaces
      {
        const nextMap = new Map<string, string>();
        const toUpsert: (typeof workspaces.$inferInsert)[] = [];
        snapshot.workspaces.forEach((ws, idx) => {
          const digest = JSON.stringify({ sortOrder: idx, data: ws });
          nextMap.set(ws.id, digest);
          if (syncCache.workspaces.get(ws.id) !== digest) {
            toUpsert.push({
              id: ws.id,
              name: ws.name,
              ownerEmail: ws.ownerEmail,
              status: ws.status || (ws.active ? 'active' : 'paused'),
              active: ws.active,
              sortOrder: idx,
              data: ws,
              updatedAt: new Date(),
            });
          }
        });
        const removedIds = Array.from(syncCache.workspaces.keys()).filter((id) => !nextMap.has(id));
        for (const chunk of chunkArray(removedIds, 200)) {
          await tx.delete(workspaces).where(inArray(workspaces.id, chunk));
        }
        for (const item of toUpsert) {
          await tx
            .insert(workspaces)
            .values(item)
            .onConflictDoUpdate({
              target: workspaces.id,
              set: {
                name: item.name,
                ownerEmail: item.ownerEmail,
                status: item.status,
                active: item.active,
                sortOrder: item.sortOrder,
                data: item.data,
                updatedAt: item.updatedAt,
              },
            });
        }
        syncCache.workspaces = nextMap;
      }

      // 2. Team members
      {
        const nextMap = new Map<string, string>();
        const toUpsert: (typeof teamMembers.$inferInsert)[] = [];
        snapshot.teamMembers.forEach((m, idx) => {
          const emailKey = m.email.toLowerCase();
          const digest = JSON.stringify({
            displayName: m.displayName,
            role: m.role,
            active: m.active,
            addedBy: m.addedBy,
            createdAt: m.createdAt,
            sortOrder: idx,
          });
          nextMap.set(emailKey, digest);
          if (syncCache.teamMembers.get(emailKey) !== digest) {
            toUpsert.push({
              email: emailKey,
              displayName: m.displayName,
              role: m.role,
              active: m.active,
              addedBy: m.addedBy || '',
              createdAt: m.createdAt,
              sortOrder: idx,
            });
          }
        });
        const removedIds = Array.from(syncCache.teamMembers.keys()).filter((k) => !nextMap.has(k));
        for (const chunk of chunkArray(removedIds, 200)) {
          await tx.delete(teamMembers).where(inArray(teamMembers.email, chunk));
        }
        for (const item of toUpsert) {
          await tx
            .insert(teamMembers)
            .values(item)
            .onConflictDoUpdate({
              target: teamMembers.email,
              set: {
                displayName: item.displayName,
                role: item.role,
                active: item.active,
                addedBy: item.addedBy,
                sortOrder: item.sortOrder,
              },
            });
        }
        syncCache.teamMembers = nextMap;
      }

      // 3. Products
      {
        const nextMap = new Map<string, string>();
        const toUpsert: (typeof products.$inferInsert)[] = [];
        snapshot.products.forEach((p, idx) => {
          const digest = JSON.stringify({ sortOrder: idx, data: p });
          nextMap.set(p.id, digest);
          if (syncCache.products.get(p.id) !== digest) {
            toUpsert.push({
              id: p.id,
              name: p.name || '',
              sku: p.sku || '',
              category: p.category || '',
              price: Number(p.price) || 0,
              stock: Number(p.stock) || 0,
              inStock: p.inStock !== false,
              sortOrder: idx,
              data: p,
              updatedAt: new Date(),
            });
          }
        });
        const removedIds = Array.from(syncCache.products.keys()).filter((id) => !nextMap.has(id));
        for (const chunk of chunkArray(removedIds, 200)) {
          await tx.delete(products).where(inArray(products.id, chunk));
        }
        for (const item of toUpsert) {
          await tx
            .insert(products)
            .values(item)
            .onConflictDoUpdate({
              target: products.id,
              set: {
                name: item.name,
                sku: item.sku,
                category: item.category,
                price: item.price,
                stock: item.stock,
                inStock: item.inStock,
                sortOrder: item.sortOrder,
                data: item.data,
                updatedAt: item.updatedAt,
              },
            });
        }
        syncCache.products = nextMap;
      }

      // 4. Orders
      {
        const nextMap = new Map<string, string>();
        const toUpsert: (typeof orders.$inferInsert)[] = [];
        snapshot.orders.forEach((o, idx) => {
          const digest = JSON.stringify({ sortOrder: idx, data: o });
          nextMap.set(o.id, digest);
          if (syncCache.orders.get(o.id) !== digest) {
            toUpsert.push({
              id: o.id,
              orderCode: o.orderCode || '',
              status: o.status || 'pending',
              customerName: o.customerName || '',
              phone: o.phone || '',
              totalAmount: Number(o.totalAmount) || 0,
              createdAt: o.createdAt || new Date().toISOString(),
              sortOrder: idx,
              data: o,
              updatedAt: new Date(),
            });
          }
        });
        const removedIds = Array.from(syncCache.orders.keys()).filter((id) => !nextMap.has(id));
        for (const chunk of chunkArray(removedIds, 200)) {
          await tx.delete(orders).where(inArray(orders.id, chunk));
        }
        for (const item of toUpsert) {
          await tx
            .insert(orders)
            .values(item)
            .onConflictDoUpdate({
              target: orders.id,
              set: {
                orderCode: item.orderCode,
                status: item.status,
                customerName: item.customerName,
                phone: item.phone,
                totalAmount: item.totalAmount,
                createdAt: item.createdAt,
                sortOrder: item.sortOrder,
                data: item.data,
                updatedAt: item.updatedAt,
              },
            });
        }
        syncCache.orders = nextMap;
      }

      // 5. Customers
      {
        const nextMap = new Map<string, string>();
        const toUpsert: (typeof customers.$inferInsert)[] = [];
        for (const [k, c] of Object.entries(snapshot.customers)) {
          if (!c || typeof c !== 'object') continue;
          const key = c.key || k;
          const digest = JSON.stringify(c);
          nextMap.set(key, digest);
          if (syncCache.customers.get(key) !== digest) {
            toUpsert.push({
              key,
              displayName: c.displayName || '',
              phone: c.phone || '',
              platform: c.platform || 'notification',
              lastSeenAt: c.lastSeenAt || '',
              data: c,
            });
          }
        }
        const removedIds = Array.from(syncCache.customers.keys()).filter((k) => !nextMap.has(k));
        for (const chunk of chunkArray(removedIds, 200)) {
          await tx.delete(customers).where(inArray(customers.key, chunk));
        }
        for (const item of toUpsert) {
          await tx
            .insert(customers)
            .values(item)
            .onConflictDoUpdate({
              target: customers.key,
              set: {
                displayName: item.displayName,
                phone: item.phone,
                platform: item.platform,
                lastSeenAt: item.lastSeenAt,
                data: item.data,
              },
            });
        }
        syncCache.customers = nextMap;
      }

      // 6. Escalations
      {
        const nextMap = new Map<string, string>();
        const toUpsert: (typeof escalations.$inferInsert)[] = [];
        snapshot.escalations.forEach((esc, idx) => {
          const digest = JSON.stringify({ sortOrder: idx, data: esc });
          nextMap.set(esc.id, digest);
          if (syncCache.escalations.get(esc.id) !== digest) {
            toUpsert.push({
              id: esc.id,
              status: esc.status || 'open',
              category: esc.category || 'discount',
              createdAt: esc.createdAt || new Date().toISOString(),
              sortOrder: idx,
              data: esc,
            });
          }
        });
        const removedIds = Array.from(syncCache.escalations.keys()).filter((id) => !nextMap.has(id));
        for (const chunk of chunkArray(removedIds, 200)) {
          await tx.delete(escalations).where(inArray(escalations.id, chunk));
        }
        for (const item of toUpsert) {
          await tx
            .insert(escalations)
            .values(item)
            .onConflictDoUpdate({
              target: escalations.id,
              set: {
                status: item.status,
                category: item.category,
                createdAt: item.createdAt,
                sortOrder: item.sortOrder,
                data: item.data,
              },
            });
        }
        syncCache.escalations = nextMap;
      }

      // 7. Reply logs
      {
        const nextMap = new Map<string, string>();
        const toUpsert: (typeof replyLogs.$inferInsert)[] = [];
        snapshot.logs.forEach((log, idx) => {
          const digest = JSON.stringify({ sortOrder: idx, data: log });
          nextMap.set(log.id, digest);
          if (syncCache.replyLogs.get(log.id) !== digest) {
            toUpsert.push({
              id: log.id,
              timestamp: log.timestamp || new Date().toISOString(),
              platform: log.platform || 'notification',
              sortOrder: idx,
              data: log,
            });
          }
        });
        const removedIds = Array.from(syncCache.replyLogs.keys()).filter((id) => !nextMap.has(id));
        for (const chunk of chunkArray(removedIds, 200)) {
          await tx.delete(replyLogs).where(inArray(replyLogs.id, chunk));
        }
        for (const item of toUpsert) {
          await tx
            .insert(replyLogs)
            .values(item)
            .onConflictDoUpdate({
              target: replyLogs.id,
              set: {
                timestamp: item.timestamp,
                platform: item.platform,
                sortOrder: item.sortOrder,
                data: item.data,
              },
            });
        }
        syncCache.replyLogs = nextMap;
      }

      // 8. Audit logs
      {
        const nextMap = new Map<string, string>();
        const toUpsert: (typeof auditLogs.$inferInsert)[] = [];
        snapshot.auditLogs.forEach((a, idx) => {
          const digest = JSON.stringify({
            timestamp: a.timestamp,
            area: a.area,
            action: a.action,
            actorEmail: a.actorEmail,
            actorRole: a.actorRole,
            summary: a.summary,
            beforeSummary: a.beforeSummary || null,
            afterSummary: a.afterSummary || null,
            sortOrder: idx,
          });
          nextMap.set(a.id, digest);
          if (syncCache.auditLogs.get(a.id) !== digest) {
            toUpsert.push({
              id: a.id,
              timestamp: a.timestamp,
              area: a.area,
              action: a.action,
              actorEmail: a.actorEmail,
              actorRole: a.actorRole,
              summary: a.summary,
              beforeSummary: a.beforeSummary || null,
              afterSummary: a.afterSummary || null,
              sortOrder: idx,
            });
          }
        });
        const removedIds = Array.from(syncCache.auditLogs.keys()).filter((id) => !nextMap.has(id));
        for (const chunk of chunkArray(removedIds, 200)) {
          await tx.delete(auditLogs).where(inArray(auditLogs.id, chunk));
        }
        for (const item of toUpsert) {
          await tx
            .insert(auditLogs)
            .values(item)
            .onConflictDoUpdate({
              target: auditLogs.id,
              set: {
                timestamp: item.timestamp,
                area: item.area,
                action: item.action,
                actorEmail: item.actorEmail,
                actorRole: item.actorRole,
                summary: item.summary,
                beforeSummary: item.beforeSummary,
                afterSummary: item.afterSummary,
                sortOrder: item.sortOrder,
              },
            });
        }
        syncCache.auditLogs = nextMap;
      }
    });
  } catch (error) {
    console.error('Database persist transaction failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
