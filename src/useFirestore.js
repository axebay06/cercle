import { useState, useEffect } from "react";
import {
  doc, collection, onSnapshot, setDoc, updateDoc,
  arrayUnion, arrayRemove, addDoc, deleteDoc, serverTimestamp, getDoc, increment,
  writeBatch, getDocs,
} from "firebase/firestore";
import { db } from "./firebase";

// ─── useProfile ────────────────────────────────────────────────
export function useProfile(user) {
  const [profile, setProfile] = useState(null);

  useEffect(() => {
    if (!user?.uid) return;
    const ref = doc(db, "users", user.uid);
    const unsub = onSnapshot(ref, snap => {
      if (snap.exists()) {
        setProfile(snap.data());
      } else {
        const defaultProfile = { name: user.displayName || "", photo: user.photoURL || "", city: "", bio: "", uid: user.uid };
        setDoc(ref, defaultProfile);
        setProfile(defaultProfile);
      }
    });
    return unsub;
  }, [user?.uid]);

  const saveProfile = async (data) => {
    if (!user?.uid) return;
    const { photo, ...rest } = data;
    const toSave = { ...rest, uid: user.uid };
    if (photo && photo.length < 900000) toSave.photo = photo;
    await setDoc(doc(db, "users", user.uid), toSave, { merge: true });
  };

  return [profile, saveProfile];
}

// ─── useProfiles (plusieurs uids) ──────────────────────────────
export function useProfiles(uids) {
  const [profiles, setProfiles] = useState({});

  useEffect(() => {
    if (!uids?.length) return;
    const unsubs = uids.map(uid =>
      onSnapshot(doc(db, "users", uid), snap => {
        if (snap.exists()) setProfiles(prev => ({ ...prev, [uid]: snap.data() }));
      })
    );
    return () => unsubs.forEach(u => u());
  }, [uids?.join(",")]);

  return profiles;
}

// ─── useUserProfile ────────────────────────────────────────────
export function useUserProfile(uid) {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!uid) { setLoading(false); return; }
    const unsub = onSnapshot(doc(db, "users", uid), snap => {
      setProfile(snap.exists() ? snap.data() : null);
      setLoading(false);
    });
    return unsub;
  }, [uid]);

  return [profile, loading];
}

// ─── useEvents ─────────────────────────────────────────────────
export function useEvents(user, friendUids = []) {
  const [events, setEvents] = useState([]);

  useEffect(() => {
    if (!user?.uid) return;
    const unsub = onSnapshot(collection(db, "events"), snap => {
      const now = new Date();
      const list = snap.docs.map(d => {
        const data = { id: d.id, ...d.data() };
        if (data.dateISO && !data.started) {
          const d2 = new Date(data.dateISO);
          if (data.time) {
            const [h, m] = data.time.split(":");
            d2.setHours(Number(h), Number(m), 0, 0);
          } else {
            d2.setHours(0, 0, 0, 0);
          }
          if (d2 <= now) {
            updateDoc(doc(db, "events", d.id), { started: true });
            data.started = true;
          }
        }
        return data;
      });

      // Filtrer : seulement ses propres events + ceux de ses amis
      const allowed = new Set([user.uid, ...friendUids]);
      const filtered = list.filter(ev =>
        allowed.has(ev.organizer) ||
        (ev.participants || []).includes(user.uid)
      );

      filtered.sort((a, b) => {
        if (!a.dateISO) return 1;
        if (!b.dateISO) return -1;
        return a.dateISO.localeCompare(b.dateISO);
      });
      setEvents(filtered);
    });
    return unsub;
  }, [user?.uid]);

  const createEvent = async (data) => {
    if (!user?.uid) return;
    const userSnap = await getDoc(doc(db, "users", user.uid));
    const organizerName = userSnap.exists() ? (userSnap.data().name || "") : (user.displayName || "");
    await addDoc(collection(db, "events"), {
      ...data,
      organizer: user.uid,
      organizerName,
      participants: [user.uid],
      requests: [],
      photos: [],
      announcements: [],
      started: false,
      ended: false,
      createdAt: serverTimestamp(),
    });
  };

  const updateEvent = async (eventId, data) => {
    await updateDoc(doc(db, "events", eventId), data);
  };

  const endEvent = async (eventId) => {
    await updateDoc(doc(db, "events", eventId), { ended: true });
  };

  const deleteEvent = async (eventId) => {
    await deleteDoc(doc(db, "events", eventId));
  };

  const requestJoin = async (eventId) => {
    if (!user?.uid) return;
    await updateDoc(doc(db, "events", eventId), { requests: arrayUnion(user.uid) });
  };

  const acceptRequest = async (eventId, uid) => {
    await updateDoc(doc(db, "events", eventId), { participants: arrayUnion(uid), requests: arrayRemove(uid) });
  };

  const declineRequest = async (eventId, uid) => {
    await updateDoc(doc(db, "events", eventId), { requests: arrayRemove(uid) });
  };

  const addPhoto = async (eventId, dataUrl) => {
    await updateDoc(doc(db, "events", eventId), { photos: arrayUnion(dataUrl) });
  };

  const sendAnnouncement = async (eventId, text) => {
    const ann = {
      text,
      time: new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }),
      date: new Date().toLocaleDateString("fr-FR"),
    };
    await updateDoc(doc(db, "events", eventId), { announcements: arrayUnion(ann) });
  };

  return { events, createEvent, updateEvent, endEvent, deleteEvent, requestJoin, acceptRequest, declineRequest, addPhoto, sendAnnouncement };
}

// ─── useDirectMessages ─────────────────────────────────────────
export function useDirectMessages(myUid, friendUid) {
  const [messages, setMessages] = useState([]);

  const convId = myUid && friendUid
    ? [myUid, friendUid].sort().join("_")
    : null;

  useEffect(() => {
    if (!convId) return;
    // Marquer comme lu à l'ouverture
    setDoc(doc(db, "conversations", convId), { [`unread_${myUid}`]: 0 }, { merge: true });
    const unsub = onSnapshot(collection(db, "conversations", convId, "messages"), snap => {
      const msgs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      msgs.sort((a, b) => (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0));
      setMessages(msgs);
    });
    return unsub;
  }, [convId]);

  const sendMessage = async (text) => {
    if (!convId) return;
    const time = new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    await addDoc(collection(db, "conversations", convId, "messages"), {
      text, uid: myUid, createdAt: serverTimestamp(), time,
    });
    await setDoc(doc(db, "conversations", convId), {
      lastMessage: text,
      lastTime: time,
      lastSender: myUid,
      lastTimestamp: serverTimestamp(),
      lastAt: Date.now(), // pour le tri côté mobile
      [`unread_${myUid}`]: 0,
      [`unread_${friendUid}`]: increment(1),
    }, { merge: true });
  };

  const deleteMessage = async (msgId) => {
    if (!convId) return;
    await deleteDoc(doc(db, "conversations", convId, "messages", msgId));
    // Recalcule le dernier message pour l'aperçu (messages triés par date croissante)
    const remaining = messages.filter(m => m.id !== msgId);
    const last = remaining[remaining.length - 1];
    await setDoc(doc(db, "conversations", convId), {
      lastMessage: last?.text || "",
      lastTime: last?.time || "",
      lastAt: last?.createdAt?.seconds ? last.createdAt.seconds * 1000 : Date.now(),
      ...(last?.createdAt ? { lastTimestamp: last.createdAt } : {}),
      lastSender: last?.uid || "",
    }, { merge: true });
  };

  const deleteConversation = async () => {
    if (!convId) return;
    const snap = await getDocs(collection(db, "conversations", convId, "messages"));
    const batch = writeBatch(db);
    snap.docs.forEach(d => batch.delete(d.ref));
    batch.delete(doc(db, "conversations", convId));
    await batch.commit();
  };

  return [messages, sendMessage, deleteMessage, deleteConversation];
}

// ─── useConversationPreviews ────────────────────────────────────
export function useConversationPreviews(myUid, friendUids) {
  const [previews, setPreviews] = useState({});

  useEffect(() => {
    if (!myUid || !friendUids?.length) return;
    const unsubs = friendUids.map(fuid => {
      const convId = [myUid, fuid].sort().join("_");
      return onSnapshot(doc(db, "conversations", convId), snap => {
        if (snap.exists()) {
          setPreviews(prev => ({ ...prev, [fuid]: snap.data() }));
        }
      });
    });
    return () => unsubs.forEach(u => u());
  }, [myUid, friendUids?.join(",")]);

  return previews;
}

// ─── useSearchUsers ────────────────────────────────────────────
export function useSearchUsers(query) {
  const [results, setResults] = useState([]);

  useEffect(() => {
    if (!query || query.trim().length < 2) { setResults([]); return; }
    const q = query.trim().toLowerCase();
    const unsub = onSnapshot(collection(db, "users"), snap => {
      const found = snap.docs
        .map(d => ({ uid: d.id, ...d.data() }))
        .filter(u => (u.name || "").toLowerCase().includes(q));
      setResults(found);
    });
    return unsub;
  }, [query]);

  return results;
}

// ─── useGroupChat ───────────────────────────────────────────────
// Groupe de discussion d'un cercle — même stockage que le mobile :
// conversations/event_{eventId}/messages, avec non-lus par membre.
export function useGroupChat(eventId, myUid, memberUids) {
  const [messages, setMessages] = useState([]);
  const convId = eventId ? `event_${eventId}` : null;

  useEffect(() => {
    if (!convId) return;
    // Marquer comme lu à l'ouverture
    if (myUid) {
      setDoc(doc(db, "conversations", convId), { [`unread_${myUid}`]: 0, isGroup: true, eventId }, { merge: true }).catch(() => {});
    }
    const unsub = onSnapshot(collection(db, "conversations", convId, "messages"), snap => {
      const msgs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      msgs.sort((a, b) => (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0));
      setMessages(msgs);
    });
    return unsub;
  }, [convId, myUid]);

  const sendMessage = async (text, uid, name) => {
    if (!convId) return;
    const time = new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    await addDoc(collection(db, "conversations", convId, "messages"), {
      text, uid, name,
      createdAt: serverTimestamp(),
      time,
    });
    const updates = {
      lastMessage: text,
      lastTime: time,
      lastAt: Date.now(),
      lastSender: uid,
      isGroup: true,
      eventId,
      [`unread_${uid}`]: 0,
    };
    (memberUids || []).forEach(m => { if (m && m !== uid) updates[`unread_${m}`] = increment(1); });
    await setDoc(doc(db, "conversations", convId), updates, { merge: true });
  };

  return [messages, sendMessage];
}

// ─── useEventChatPreviews ───────────────────────────────────────
// Aperçus des groupes de cercle : { [eventId]: { lastMessage, lastAt, unread_xxx } }
export function useEventChatPreviews(myUid, eventIds) {
  const [previews, setPreviews] = useState({});

  useEffect(() => {
    if (!myUid || !eventIds?.length) return;
    const unsubs = eventIds.map(eid =>
      onSnapshot(doc(db, "conversations", `event_${eid}`), snap => {
        if (snap.exists()) setPreviews(prev => ({ ...prev, [eid]: snap.data() }));
      })
    );
    return () => unsubs.forEach(u => u());
  }, [myUid, eventIds?.join(",")]);

  return previews;
}

// ─── useFriends ────────────────────────────────────────────────
// Système de demandes d'amis — même modèle que le mobile :
// friendRequests/{uid} → { pending: [uid…] }
export function useFriends(user) {
  const [friends, setFriends] = useState([]);
  const [pendingUids, setPendingUids] = useState([]);
  const [pendingRequests, setPendingRequests] = useState([]);

  useEffect(() => {
    if (!user?.uid) return;
    const ref = doc(db, "friends", user.uid);
    const unsub = onSnapshot(ref, async snap => {
      if (!snap.exists()) { setFriends([]); return; }
      const uids = snap.data().list || [];
      if (uids.length === 0) { setFriends([]); return; }
      const profiles = await Promise.all(
        uids.map(async uid => {
          const pSnap = await getDoc(doc(db, "users", uid));
          return pSnap.exists() ? { uid, ...pSnap.data() } : { uid, name: uid, photo: "" };
        })
      );
      setFriends(profiles);
    });
    return unsub;
  }, [user?.uid]);

  // Demandes reçues
  useEffect(() => {
    if (!user?.uid) return;
    const unsub = onSnapshot(doc(db, "friendRequests", user.uid), snap => {
      setPendingUids(snap.exists() ? (snap.data().pending || []) : []);
    }, () => setPendingUids([]));
    return unsub;
  }, [user?.uid]);

  // Profils des demandeurs
  useEffect(() => {
    if (!pendingUids.length) { setPendingRequests([]); return; }
    Promise.all(
      pendingUids.map(async uid => {
        const s = await getDoc(doc(db, "users", uid));
        return s.exists() ? { uid, ...s.data() } : { uid, name: "Utilisateur", photo: "" };
      })
    ).then(setPendingRequests);
  }, [pendingUids.join(",")]);

  const sendFriendRequest = async (uid) => {
    if (!user?.uid || !uid || uid === user.uid) return;
    await setDoc(doc(db, "friendRequests", uid), { pending: arrayUnion(user.uid) }, { merge: true });
  };

  const acceptFriendRequest = async (fromUid) => {
    if (!user?.uid || !fromUid) return;
    for (const [a, b] of [[user.uid, fromUid], [fromUid, user.uid]]) {
      const ref = doc(db, "friends", a);
      const snap = await getDoc(ref);
      if (!snap.exists()) await setDoc(ref, { list: [b] });
      else await updateDoc(ref, { list: arrayUnion(b) });
    }
    await updateDoc(doc(db, "friendRequests", user.uid), { pending: arrayRemove(fromUid) }).catch(() => {});
    // Fait remonter la nouvelle conversation en haut des listes
    const convId = [user.uid, fromUid].sort().join("_");
    await setDoc(doc(db, "conversations", convId), { lastAt: Date.now(), lastMessage: "", lastTime: "" }, { merge: true });
  };

  const declineFriendRequest = async (fromUid) => {
    if (!user?.uid || !fromUid) return;
    await updateDoc(doc(db, "friendRequests", user.uid), { pending: arrayRemove(fromUid) }).catch(() => {});
  };

  return { friends, pendingRequests, sendFriendRequest, acceptFriendRequest, declineFriendRequest };
}