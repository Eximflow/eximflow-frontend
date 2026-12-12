const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether a route param is a shipment id (UUID) rather than its reference. Kept apart from hooks.ts so mocks can use it without registering the shipments mock. */
export const isShipmentId = (key: string) => UUID.test(key);
