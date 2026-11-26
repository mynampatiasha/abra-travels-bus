import { BANNER_PERMISSIONS } from '../../admin-banners/admin-banners.model';
import {
  definePermissions,
  EVERY_ACCOUNT_KIND,
  PLATFORM_AND_OPERATOR,
  PLATFORM_ONLY,
} from './permission-definition';

const WITH_PARTNERS = ['STAFF', 'OPERATOR_STAFF', 'PARTNER_USER'] as const;
const WITH_FIELD_STAFF = ['STAFF', 'OPERATOR_STAFF', 'DRIVER', 'PARTNER_USER', 'CUSTOMER'] as const;
const BOOKING_CHANNELS = ['STAFF', 'OPERATOR_STAFF', 'PARTNER_USER', 'CUSTOMER'] as const;

/**
 * Permission groups, one per module. Only capabilities that exist or are needed by the
 * authorization foundation are declared; each business module adds its own group here when it is
 * built (documentation/authorization.md §2).
 */

export const USER_PERMISSIONS = definePermissions('users', {
  read: {
    name: 'View users',
    description: 'List and view user accounts within the data scope.',
    grantableTo: WITH_PARTNERS,
  },
  create: {
    name: 'Create users',
    description: 'Create user accounts within the data scope.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  update: {
    name: 'Edit users',
    description: 'Change user account details and status.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  delete: {
    name: 'Delete users',
    description: 'Deactivate or remove user accounts.',
    grantableTo: PLATFORM_ONLY,
    sensitive: true,
  },
});

export const USER_ROLE_PERMISSIONS = definePermissions('users.roles', {
  assign: {
    name: 'Assign roles',
    description: 'Change the roles of another user.',
    grantableTo: PLATFORM_AND_OPERATOR,
    sensitive: true,
  },
});

export const USER_PERMISSION_PERMISSIONS = definePermissions('users.permissions', {
  read: {
    name: 'View user permissions',
    description: 'View the roles, overrides and effective permissions of another user.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  manage: {
    name: 'Manage user permissions',
    description: 'Grant or deny individual permissions for another user.',
    grantableTo: PLATFORM_AND_OPERATOR,
    sensitive: true,
  },
});

export const USER_DATA_SCOPE_PERMISSIONS = definePermissions('users.data-scope', {
  manage: {
    name: 'Manage data scope',
    description: 'Change which operators or records another user can reach.',
    grantableTo: PLATFORM_ONLY,
    sensitive: true,
  },
});

export const ROLE_PERMISSIONS = definePermissions('roles', {
  read: {
    name: 'View roles and permissions',
    description: 'View the role catalogue and the permission catalogue.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  manage: {
    name: 'Manage roles and the access matrix',
    description: 'Create, rename and delete roles and change what each role may do on each page.',
    grantableTo: PLATFORM_AND_OPERATOR,
    sensitive: true,
  },
});

export const BOOKING_PERMISSIONS = definePermissions('bookings', {
  read: {
    name: 'View bookings',
    description: 'View bookings within the data scope.',
    grantableTo: WITH_FIELD_STAFF,
  },
  create: {
    name: 'Create bookings',
    description: 'Create bookings.',
    grantableTo: BOOKING_CHANNELS,
  },
  update: {
    name: 'Edit bookings',
    description: 'Change passenger or contact details of a booking.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  cancel: {
    name: 'Cancel bookings',
    description: 'Cancel bookings or individual seats.',
    grantableTo: BOOKING_CHANNELS,
  },
  export: {
    name: 'Export bookings',
    description: 'Download the bookings list as CSV or Excel.',
    grantableTo: PLATFORM_ONLY,
  },
});

export const BUS_PERMISSIONS = definePermissions('buses', {
  read: { name: 'View buses', description: 'View buses.', grantableTo: PLATFORM_AND_OPERATOR },
  create: { name: 'Add buses', description: 'Add buses.', grantableTo: PLATFORM_AND_OPERATOR },
  update: { name: 'Edit buses', description: 'Edit buses.', grantableTo: PLATFORM_AND_OPERATOR },
  delete: {
    name: 'Remove buses',
    description: 'Remove buses.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
});

export const CATALOGUE_PERMISSIONS = definePermissions('catalogue', {
  read: {
    name: 'View the platform catalogue',
    description: 'View cities and bus types, including inactive ones.',
    grantableTo: PLATFORM_ONLY,
  },
  manage: {
    name: 'Manage the platform catalogue',
    description: 'Create, edit, enable and disable cities and bus types.',
    grantableTo: PLATFORM_ONLY,
  },
  delete: {
    name: 'Delete catalogue records',
    description: 'Delete cities, places, bus types and amenities, and restore what was deleted.',
    grantableTo: PLATFORM_ONLY,
    sensitive: true,
  },
  export: {
    name: 'Export catalogue lists',
    description: 'Download the catalogue lists (places, cities, bus types) as CSV or Excel.',
    grantableTo: PLATFORM_ONLY,
  },
});

export const DOCUMENT_PERMISSIONS = definePermissions('documents', {
  read: {
    name: 'View required documents',
    description: 'View the documents an operator and its buses must provide to be approved.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  manage: {
    name: 'Manage required documents',
    description: 'Add, edit, enable and disable the document types operators must provide.',
    grantableTo: PLATFORM_ONLY,
  },
  review: {
    name: 'Review onboarding submissions',
    description:
      'Check the documents of an operator or a bus, and approve or reject the submission.',
    grantableTo: PLATFORM_ONLY,
    sensitive: true,
  },
  upload: {
    name: 'Upload documents',
    description: 'Upload document files for an operator, within the data scope.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  view: {
    name: 'View uploaded documents',
    description: 'Open and download uploaded document files, within the data scope.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  delete: {
    name: 'Delete document types and KYC questions',
    description: 'Delete document types, KYC questions and rules, and restore what was deleted.',
    grantableTo: PLATFORM_ONLY,
    sensitive: true,
  },
  export: {
    name: 'Export onboarding lists',
    description: 'Download the document types, KYC questionnaire and KYC submission lists.',
    grantableTo: PLATFORM_ONLY,
  },
});

export const ROUTE_PERMISSIONS = definePermissions('routes', {
  read: {
    name: 'View routes',
    description: 'View routes and boarding and dropping locations.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  create: {
    name: 'Create routes',
    description: 'Create routes and boarding and dropping locations.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  update: {
    name: 'Edit routes',
    description: 'Edit, enable and disable routes and boarding and dropping locations.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
});

export const TRIP_PERMISSIONS = definePermissions('trips', {
  read: { name: 'View trips', description: 'View trips.', grantableTo: EVERY_ACCOUNT_KIND },
  create: {
    name: 'Create trips',
    description: 'Create trips.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  update: {
    name: 'Edit trips',
    description: 'Edit trips and update their status.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  publish: {
    name: 'Publish trips',
    description: 'Put a trip on sale so that customers can find it.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  cancel: {
    name: 'Cancel trips',
    description: 'Cancel a trip and refund its bookings.',
    grantableTo: PLATFORM_AND_OPERATOR,
    sensitive: true,
  },
  operate: {
    name: 'Operate trips',
    description: 'Board passengers, start trips, report delays, check in passengers and end trips.',
    grantableTo: WITH_FIELD_STAFF,
  },
});

export const FARE_PERMISSIONS = definePermissions('fares', {
  read: {
    name: 'View fares',
    description: 'View fare rules.',
    grantableTo: BOOKING_CHANNELS,
  },
  create: {
    name: 'Create fares',
    description: 'Create fare rules.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  update: {
    name: 'Edit fares',
    description: 'Change fare rules.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
});

export const REPORT_PERMISSIONS = definePermissions('reports', {
  read: { name: 'View reports', description: 'View reports.', grantableTo: WITH_PARTNERS },
});

export const SETTLEMENT_PERMISSIONS = definePermissions('settlements', {
  read: {
    name: 'View settlements',
    description: 'View settlement statements.',
    grantableTo: WITH_PARTNERS,
  },
  // Phase 6 (appended, C8): the money-out actions.
  manage: {
    name: 'Manage settlements',
    description:
      'Generate settlements, approve them, put them on hold and release them, add adjustments and answer operator queries.',
    grantableTo: PLATFORM_ONLY,
  },
  pay: {
    name: 'Pay settlements',
    description:
      'Download the payout file, mark a settlement paid with its bank reference, and send approved settlements to the payout batch.',
    grantableTo: PLATFORM_ONLY,
    sensitive: true,
  },
  export: {
    name: 'Export settlements',
    description: 'Download settlements as CSV or Excel, and the settlement statements.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  query: {
    name: 'Raise settlement queries',
    description: 'Raise a query on a settlement and add a note to it (the operator side).',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  gst: {
    name: 'GST statement',
    description: 'Download the draft GST statement (not accountant-approved).',
    grantableTo: PLATFORM_ONLY,
    sensitive: true,
  },
});

export const CUSTOMER_PERMISSIONS = definePermissions('customers', {
  read: {
    name: 'View customers',
    description: 'View customer profiles.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  update: {
    name: 'Edit customers',
    description: 'Edit customer profiles.',
    grantableTo: PLATFORM_ONLY,
  },
});

export const OPERATOR_PERMISSIONS = definePermissions('operators', {
  read: {
    name: 'View operators',
    description: 'View operator profiles.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  create: {
    name: 'Create operators',
    description: 'Register operators.',
    grantableTo: PLATFORM_ONLY,
  },
  update: {
    name: 'Edit operators',
    description: 'Edit operator profiles.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  approve: {
    name: 'Approve and suspend operators',
    description: 'Approve, reject, suspend and reactivate operators.',
    grantableTo: PLATFORM_ONLY,
    sensitive: true,
  },
  delete: {
    name: 'Delete operators and invitations',
    description: 'Delete operators and operator invitations, and restore what was deleted.',
    grantableTo: PLATFORM_ONLY,
    sensitive: true,
  },
  export: {
    name: 'Export operator lists',
    description: 'Download the operator and invitation lists.',
    grantableTo: PLATFORM_ONLY,
  },
});

export const PARTNER_PERMISSIONS = definePermissions('partners', {
  read: { name: 'View partners', description: 'View partners.', grantableTo: WITH_PARTNERS },
  create: { name: 'Create partners', description: 'Onboard partners.', grantableTo: PLATFORM_ONLY },
  update: { name: 'Edit partners', description: 'Edit partners.', grantableTo: PLATFORM_ONLY },
});

export const NOTIFICATION_PERMISSIONS = definePermissions('notifications', {
  read: {
    name: 'View notifications',
    description: 'View sent notifications and their delivery status.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  manage: {
    name: 'Manage notifications',
    description: 'Manage templates and resend notifications.',
    grantableTo: PLATFORM_ONLY,
  },
  delete: {
    name: 'Delete notifications',
    description: 'Delete draft announcements and notifications.',
    grantableTo: PLATFORM_ONLY,
  },
});

export const MESSAGE_PERMISSIONS = definePermissions('messages', {
  read: {
    name: 'View messages sent',
    description:
      'View the WhatsApp messages and emails the platform sent, with their delivery status.',
    grantableTo: PLATFORM_ONLY,
  },
  resend: {
    name: 'Resend messages',
    description: 'Send a WhatsApp message or email again.',
    grantableTo: PLATFORM_ONLY,
  },
});

export const MAINTENANCE_PERMISSIONS = definePermissions('maintenance', {
  bypass: {
    name: 'Sign in during maintenance',
    description: 'Keep using the admin portal while it is in maintenance, so nobody is locked out.',
    grantableTo: PLATFORM_ONLY,
    sensitive: true,
  },
});

export const SETTING_PERMISSIONS = definePermissions('settings', {
  read: { name: 'View settings', description: 'View system settings.', grantableTo: PLATFORM_ONLY },
  update: {
    name: 'Change settings',
    description: 'Change system settings.',
    grantableTo: PLATFORM_ONLY,
    sensitive: true,
  },
});

export const AUDIT_PERMISSIONS = definePermissions('audit', {
  read: {
    name: 'View audit log',
    description: 'View the audit trail within the data scope.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  export: {
    name: 'Export audit log',
    description: 'Download the audit trail, within the data scope, as CSV or Excel.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
});

/** Payout and fees: the platform payout settings, fees and cancellation refund slabs. */
export const PAYOUT_PERMISSIONS = definePermissions('payout', {
  read: {
    name: 'View payout and fees',
    description: 'View the payout settings, customer fees and cancellation refund slabs.',
    grantableTo: PLATFORM_ONLY,
  },
  manage: {
    name: 'Change payout and fees',
    description: 'Change the payout settings, customer fees and add refund slabs.',
    grantableTo: PLATFORM_ONLY,
    sensitive: true,
  },
  export: {
    name: 'Export refund slabs',
    description: 'Download the cancellation refund slabs as CSV or Excel.',
    grantableTo: PLATFORM_ONLY,
  },
  delete: {
    name: 'Remove refund slabs',
    description: 'Remove cancellation refund slabs, and restore what was removed.',
    grantableTo: PLATFORM_ONLY,
    sensitive: true,
  },
});

export const COMMISSION_PERMISSIONS = definePermissions('commissions', {
  read: {
    name: 'View commission',
    description: 'View the commission rules, the default and the change history.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  manage: {
    name: 'Manage commission',
    description: 'Add commission rules, save new versions, switch them on or off and set the default.',
    grantableTo: PLATFORM_ONLY,
  },
  delete: {
    name: 'Delete commission rules',
    description: 'Delete commission rules and restore the ones that were deleted.',
    grantableTo: PLATFORM_ONLY,
    sensitive: true,
  },
  export: {
    name: 'Export commission rules',
    description: 'Download the commission rules as CSV or Excel.',
    grantableTo: PLATFORM_ONLY,
  },
});

export const PAYMENT_PERMISSIONS = definePermissions('payments', {
  read: {
    name: 'View payments',
    description: 'View payments, what each one was for and what was sent back.',
    grantableTo: PLATFORM_ONLY,
  },
  export: {
    name: 'Export payments',
    description: 'Download the payments list as CSV or Excel.',
    grantableTo: PLATFORM_ONLY,
  },
});

export const REFUND_PERMISSIONS = definePermissions('refunds', {
  read: {
    name: 'View refunds',
    description: 'View refunds, their proofs and the number cards.',
    grantableTo: PLATFORM_ONLY,
  },
  manage: {
    name: 'Manage refunds',
    description: 'Approve, reject with proof, retry and mark refunds paid.',
    grantableTo: PLATFORM_ONLY,
    sensitive: true,
  },
  export: {
    name: 'Export refunds',
    description: 'Download the refunds list as CSV or Excel.',
    grantableTo: PLATFORM_ONLY,
  },
});

export const OFFER_PERMISSIONS = definePermissions('offers', {
  read: {
    name: 'View offers and coupons',
    description: 'View the offers and coupons, and how often each was used.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  manage: {
    name: 'Manage offers and coupons',
    description: 'Create coupons, change them, and pause or resume them.',
    grantableTo: PLATFORM_ONLY,
  },
  request: {
    name: 'Request an offer',
    description: 'Ask Abra for an offer on your own buses, and take back a request nobody has decided yet.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  delete: {
    name: 'Delete coupons',
    description: 'Delete a coupon that nobody has used.',
    grantableTo: PLATFORM_ONLY,
    sensitive: true,
  },
  export: {
    name: 'Export coupons',
    description: 'Download the coupons list as CSV or Excel.',
    grantableTo: PLATFORM_ONLY,
  },
});

export const CONTENT_PERMISSIONS = definePermissions('content', {
  read: {
    name: 'View help content',
    description: 'View the information pages, the FAQs and the contact details.',
    grantableTo: PLATFORM_ONLY,
  },
  manage: {
    name: 'Manage help content',
    description: 'Edit the information pages, the FAQs and the contact details.',
    grantableTo: PLATFORM_ONLY,
  },
});

export const CUSTOMER_ACCOUNT_PERMISSIONS = definePermissions('customers.account', {
  delete: {
    name: 'Delete customer accounts',
    description: 'Delete a customer account and bring back one that was deleted.',
    grantableTo: PLATFORM_ONLY,
    sensitive: true,
  },
});

export const SUPPORT_PERMISSIONS = definePermissions('support', {
  read: {
    name: 'View support tickets',
    description: 'View the support tickets, their replies and the ready-made replies.',
    grantableTo: PLATFORM_ONLY,
  },
  manage: {
    name: 'Answer support tickets',
    description: 'Assign, reply to, resolve and reopen tickets, and keep the ready-made replies.',
    grantableTo: PLATFORM_ONLY,
  },
});

export const SAFETY_PERMISSIONS = definePermissions('safety', {
  read: {
    name: 'View safety and SOS',
    description: 'View SOS alerts, incidents, trip shares, and safety settings.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  manage: {
    name: 'Manage safety and SOS',
    description: 'Acknowledge, escalate, resolve SOS alerts, manage incidents and safety settings.',
    grantableTo: PLATFORM_ONLY,
  },
  export: {
    name: 'Export safety records',
    description: 'Download SOS alerts and incidents lists as CSV or Excel.',
    grantableTo: PLATFORM_ONLY,
  },
  delete: {
    name: 'Delete incidents and revoke shares',
    description: 'Delete incidents and revoke trip sharing links.',
    grantableTo: PLATFORM_ONLY,
    sensitive: true,
  },
});

export const TRACKING_PERMISSIONS = definePermissions('tracking', {
  send: {
    name: 'Send tracking updates',
    description: 'Send live bus GPS location coordinates.',
    grantableTo: WITH_FIELD_STAFF,
  },
});

export const DRIVER_RULE_PERMISSIONS = definePermissions('driver-rules', {
  read: {
    name: 'View driver rules',
    description: 'View checklist items and report types.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  manage: {
    name: 'Manage driver rules',
    description: 'Create, edit and delete checklist items and report types.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  export: {
    name: 'Export driver rules',
    description: 'Download driver rules and checklists as CSV.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
});

export const DRIVER_REPORT_PERMISSIONS = definePermissions('driver-reports', {
  read: {
    name: 'View driver reports',
    description: 'View driver reports and trip checklist records.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  manage: {
    name: 'Manage driver reports',
    description: 'Approve, return and remind driver reports.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  export: {
    name: 'Export driver reports',
    description: 'Download driver reports and checklist records as CSV.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
});

/**
 * The operator cancels one customer booking and pays the refund itself (owner decision, 22 Nov
 * 2026): a full refund (fare, GST and fee), bearer OPERATOR, deducted in its settlement (C24).
 * Separate from bookings.cancel, which booking counter staff and customers hold.
 */
export const OPERATOR_BOOKING_PERMISSIONS = definePermissions('operator-bookings', {
  cancel: {
    name: 'Cancel customer bookings (operator pays)',
    description:
      'Cancel a customer booking or some of its seats before departure; the customer gets everything back and the refund is deducted in the settlement.',
    // Platform staff may hold it (the wildcard covers every key) but the endpoint only serves operator accounts
    grantableTo: PLATFORM_AND_OPERATOR,
    sensitive: true,
  },
});

export const RATING_PERMISSIONS = definePermissions('ratings', {
  read: {
    name: 'View customer ratings',
    description: 'View trip ratings and customer feedback within the data scope.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
  manage: {
    name: 'Manage rating follow-ups',
    description: 'Mark customer rating follow-up calls as complete.',
    grantableTo: PLATFORM_AND_OPERATOR,
  },
});

/** Every permission of the platform. A new module's group is added to this object. */
export const PERMISSION_CATALOG = {
  ...USER_PERMISSIONS,
  ...USER_ROLE_PERMISSIONS,
  ...USER_PERMISSION_PERMISSIONS,
  ...USER_DATA_SCOPE_PERMISSIONS,
  ...ROLE_PERMISSIONS,
  ...BOOKING_PERMISSIONS,
  ...BUS_PERMISSIONS,
  ...CATALOGUE_PERMISSIONS,
  ...DOCUMENT_PERMISSIONS,
  ...ROUTE_PERMISSIONS,
  ...TRIP_PERMISSIONS,
  ...FARE_PERMISSIONS,
  ...REPORT_PERMISSIONS,
  ...SETTLEMENT_PERMISSIONS,
  ...CUSTOMER_PERMISSIONS,
  ...OPERATOR_PERMISSIONS,
  ...PARTNER_PERMISSIONS,
  ...NOTIFICATION_PERMISSIONS,
  ...MESSAGE_PERMISSIONS,
  ...MAINTENANCE_PERMISSIONS,
  ...SETTING_PERMISSIONS,
  ...AUDIT_PERMISSIONS,
  ...BANNER_PERMISSIONS,
  ...COMMISSION_PERMISSIONS,
  ...OFFER_PERMISSIONS,
  ...PAYMENT_PERMISSIONS,
  ...PAYOUT_PERMISSIONS,
  ...CONTENT_PERMISSIONS,
  ...CUSTOMER_ACCOUNT_PERMISSIONS,
  ...SUPPORT_PERMISSIONS,
  ...SAFETY_PERMISSIONS,
  ...TRACKING_PERMISSIONS,
  ...REFUND_PERMISSIONS,
  ...DRIVER_RULE_PERMISSIONS,
  ...DRIVER_REPORT_PERMISSIONS,
  ...OPERATOR_BOOKING_PERMISSIONS,
  ...RATING_PERMISSIONS,
} as const;

/** Union of every declared permission key; the only values `@RequirePermission` accepts. */
export type PermissionKey = keyof typeof PERMISSION_CATALOG;
