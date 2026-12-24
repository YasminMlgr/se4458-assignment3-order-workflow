import { handler as validateOrder } from './validateOrder.mjs';
import { handler as registerOrder } from './registerOrder.mjs';
import { handler as checkCustomer } from './checkCustomer.mjs';
import { handler as checkProduct } from './checkProduct.mjs';
import { handler as calculateTotal } from './calculateTotal.mjs';
import { handler as reserveInventory } from './reserveInventory.mjs';
import { handler as processPayment } from './processPayment.mjs';
import { handler as confirmOrder } from './confirmOrder.mjs';
import { handler as closeOrder } from './closeOrder.mjs';
import { handler as sendNotification } from './sendNotification.mjs';
import { handler as aggregateOrders } from './aggregateOrders.mjs';
import { handler as saveReport } from './saveReport.mjs';

export const handlers = {
  validateOrder,
  registerOrder,
  checkCustomer,
  checkProduct,
  calculateTotal,
  reserveInventory,
  processPayment,
  confirmOrder,
  closeOrder,
  sendNotification,
  aggregateOrders,
  saveReport,
};
