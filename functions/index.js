const { onSchedule } = require("firebase-functions/v2/scheduler");
const { getFirestore } = require("firebase-admin/firestore");
const admin = require("firebase-admin");

admin.initializeApp();

// Toutes les 5 minutes : démarre les events dont l'heure est arrivée
exports.autoStartEvents = onSchedule("*/5 * * * *", async () => {
  const db = getFirestore();
  const now = Date.now();
  const snap = await db.collection("events").get();

  const batch = db.batch();
  let count = 0;

  snap.docs.forEach(doc => {
    const ev = doc.data();
    if (ev.started === true || ev.ended === true) return;
    const dateStr = ev.dateISO || "";
    const timeStr = ev.time || "00:00";
    if (!dateStr) return;
    const eventTs = new Date(`${dateStr}T${timeStr}:00`).getTime();
    if (eventTs && eventTs <= now) {
      batch.update(doc.ref, { started: true });
      count++;
    }
  });

  if (count > 0) await batch.commit();
  console.log(`Auto-started ${count} events`);
});

// Toutes les heures : termine les events 4h après leur début
exports.autoEndEvents = onSchedule("0 * * * *", async () => {
  const db = getFirestore();
  const now = Date.now();
  const snap = await db.collection("events").get();

  const batch = db.batch();
  let count = 0;

  snap.docs.forEach(doc => {
    const ev = doc.data();
    if (ev.ended === true) return;
    const dateStr = ev.dateISO || "";
    const timeStr = ev.time || "23:59";
    if (!dateStr) return;
    const startTs = new Date(`${dateStr}T${timeStr}:00`).getTime();
    const endTs = startTs + 4 * 60 * 60 * 1000; // +4h après le début
    if (endTs && endTs <= now) {
      batch.update(doc.ref, { ended: true });
      count++;
    }
  });

  if (count > 0) await batch.commit();
  console.log(`Auto-ended ${count} events`);
});
