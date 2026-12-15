// الحالة المشتركة: كل المتغيرات العامة المعاد إسنادها في الأصل صارت حقولًا في S
export const S = {
  pushVapidPublicKey: null,
  pushBusy: false,
  pushInit: false,
  C: [],
  I: [],
  Y: [],
  U: [],
  admin: false,
  channel: null,
  timer: undefined,
  loading: false,
  dirty: false,
  state: {},
  screen: 'stats',
  detailCustomerId: null,
  imagePreviewUrls: [],
  imagePreviewHistoryEntry: false,
  ignoreImagePreviewPop: false,
  editingUserId: null,
  dialogResolver: null,
  signedIn: false,
  customerOptionsOpen: false,
  customerActiveIndex: -1,
  custLinkBusy: false,
};

export const TX = {};            // كشف كامل لكل عميل (يُجلب منفردة حتى لا يُقتطع)
export const TX_INV = 'id,total,note,kind,created_at,voided_at,void_reason,edited_at,profiles!invoices_created_by_fkey(name)';
export const TX_PAY = 'id,amount,note,created_at,voided_at,void_reason,edited_at,profiles!payments_created_by_fkey(name)';
