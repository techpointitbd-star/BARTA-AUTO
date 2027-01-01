import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import type {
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
  WholesaleConfig,
  WorkspaceSummary,
} from '../types.ts';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default(''),
  role: text('role').notNull().default('staff'),
  lastLoginAt: timestamp('last_login_at').defaultNow(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const shopProfiles = pgTable('shop_profiles', {
  id: serial('id').primaryKey(),
  shopKey: text('shop_key').notNull().unique(),
  ownerUid: text('owner_uid').notNull().default(''),
  orderCounter: integer('order_counter').notNull().default(1001),
  revision: integer('revision').notNull().default(1),
  settings: jsonb('settings').$type<StoreSettings>().notNull(),
  phoneBridge: jsonb('phone_bridge').$type<PhoneBridgeConfig>().notNull(),
  replyStats: jsonb('reply_stats').$type<ReplyStats>().notNull(),
  metaCloud: jsonb('meta_cloud').$type<Record<string, unknown>>().notNull(),
  integrations: jsonb('integrations').$type<Record<string, unknown>>().notNull(),
  wholesaleConfig: jsonb('wholesale_config').$type<WholesaleConfig>().notNull(),
  inventoryConfig: jsonb('inventory_config').$type<InventoryConfig>().notNull(),
  financeConfig: jsonb('finance_config').$type<ProfitLossConfig>().notNull(),
  deletedProductIds: jsonb('deleted_product_ids').$type<string[]>().notNull().default([]),
  deletedOrderIds: jsonb('deleted_order_ids').$type<string[]>().notNull().default([]),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const workspaces = pgTable('workspaces', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  ownerEmail: text('owner_email').notNull(),
  status: text('status').notNull().default('active'),
  active: boolean('active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  data: jsonb('data').$type<WorkspaceSummary>().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const teamMembers = pgTable('team_members', {
  email: text('email').primaryKey(),
  displayName: text('display_name').notNull(),
  role: text('role').notNull().default('moderator'),
  active: boolean('active').notNull().default(true),
  addedBy: text('added_by').notNull().default(''),
  createdAt: text('created_at').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
});

export const products = pgTable('products', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  sku: text('sku').notNull().default(''),
  category: text('category').notNull().default(''),
  price: doublePrecision('price').notNull().default(0),
  stock: doublePrecision('stock').notNull().default(0),
  inStock: boolean('in_stock').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  data: jsonb('data').$type<Product>().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const orders = pgTable('orders', {
  id: text('id').primaryKey(),
  orderCode: text('order_code').notNull(),
  status: text('status').notNull().default('pending'),
  customerName: text('customer_name').notNull().default(''),
  phone: text('phone').notNull().default(''),
  totalAmount: doublePrecision('total_amount').notNull().default(0),
  createdAt: text('created_at').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  data: jsonb('data').$type<Order>().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const customers = pgTable('customers', {
  key: text('key').primaryKey(),
  displayName: text('display_name').notNull().default(''),
  phone: text('phone').notNull().default(''),
  platform: text('platform').notNull().default('notification'),
  lastSeenAt: text('last_seen_at').notNull().default(''),
  data: jsonb('data').$type<CustomerProfile>().notNull(),
});

export const escalations = pgTable('escalations', {
  id: text('id').primaryKey(),
  status: text('status').notNull().default('open'),
  category: text('category').notNull().default('discount'),
  createdAt: text('created_at').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  data: jsonb('data').$type<Escalation>().notNull(),
});

export const replyLogs = pgTable('reply_logs', {
  id: text('id').primaryKey(),
  timestamp: text('timestamp').notNull(),
  platform: text('platform').notNull().default('notification'),
  sortOrder: integer('sort_order').notNull().default(0),
  data: jsonb('data').$type<ReplyLog>().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: text('id').primaryKey(),
  timestamp: text('timestamp').notNull(),
  area: text('area').notNull(),
  action: text('action').notNull(),
  actorEmail: text('actor_email').notNull(),
  actorRole: text('actor_role').notNull(),
  summary: text('summary').notNull(),
  beforeSummary: text('before_summary'),
  afterSummary: text('after_summary'),
  sortOrder: integer('sort_order').notNull().default(0),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
});

export const usersRelations = relations(users, ({ many }) => ({
  teamMemberships: many(teamMembers),
  auditEntries: many(auditLogs),
}));

export const teamMembersRelations = relations(teamMembers, ({ one }) => ({
  user: one(users, {
    fields: [teamMembers.userId],
    references: [users.id],
  }),
}));

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  actor: one(users, {
    fields: [auditLogs.userId],
    references: [users.id],
  }),
}));
