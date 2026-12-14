// src/queue.js: the RabbitMQ connection. The api puts transcode jobs in; the worker takes them out.
const amqp = require("amqplib");

const URL = process.env.RABBITMQ_URL || "amqp://minitube:minitube@localhost:5672";
const QUEUE = "transcode";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let channel = null;

// Connect once, and make sure the queue exists. RabbitMQ may still be starting, so retry.
async function connect() {
  for (let attempt = 1; attempt <= 30; attempt++) {
    try {
      const connection = await amqp.connect(URL);
      channel = await connection.createConfirmChannel(); // RabbitMQ confirms every message it stores
      await channel.assertQueue(QUEUE, { durable: true }); // the queue survives a RabbitMQ restart
      return channel;
    } catch (err) {
      await sleep(1000);
    }
  }
  throw new Error("RabbitMQ did not answer within 30 s");
}

// Add a job to the queue, and wait until RabbitMQ confirms it has stored it.
async function publishJob(job) {
  channel.sendToQueue(QUEUE, Buffer.from(JSON.stringify(job)), { persistent: true });
  await channel.waitForConfirms();
}

module.exports = { QUEUE, connect, publishJob };
