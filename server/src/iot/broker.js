const net = require('net');
const { Aedes } = require('aedes');
const iot = require('../services/iot');

const TOPIC = /^chargespot\/chargers\/([^/]+)\/events$/;

/** Starts an embedded MQTT broker and routes charger messages to the IoT service. */
async function startBroker(port) {
  const broker = await Aedes.createBroker();
  broker.on('publish', (packet, client) => {
    const m = TOPIC.exec(packet.topic);
    if (!m) return;
    iot.processSensorMessage(m[1], packet.payload.toString())
      .catch((e) => console.error('[iot] failed to process message:', e.message));
  });
  const server = net.createServer(broker.handle);
  await new Promise((resolve) => server.listen(port, resolve));
  const publish = (chargerId, payload) =>
    new Promise((resolve) => broker.publish(
      { topic: `chargespot/chargers/${chargerId}/events`, payload: Buffer.from(JSON.stringify(payload)), qos: 0, retain: false },
      resolve));
  const close = () => new Promise((resolve) => server.close(() => broker.close(resolve)));
  return { broker, server, publish, close };
}

module.exports = { startBroker, TOPIC };
