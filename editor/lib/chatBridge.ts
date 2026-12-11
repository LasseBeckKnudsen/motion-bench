// How other panels hand the chat a message: it goes to the active session, or starts one. The inbox outlives a
// chat panel that is not mounted yet; the event wakes one that is.
export interface ChatInboxItem {
  message: string;
  /** Workspace paths of pictures that go with the message. */
  images?: string[];
}

const INBOX = 'motion-bench.chat.inbox';
export const CHAT_EVENT = 'motion-bench:chat';

export function sendToChat(item: ChatInboxItem): void {
  localStorage.setItem(INBOX, JSON.stringify([...takeInbox(), item]));
  window.dispatchEvent(new Event(CHAT_EVENT));
}

export function takeInbox(): ChatInboxItem[] {
  try {
    const items = JSON.parse(localStorage.getItem(INBOX) ?? '[]') as ChatInboxItem[];
    localStorage.removeItem(INBOX);
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

export const PLAY_EVENT = 'motion-bench:play';
/** Plays a clip in the Look player (a widget's Play button). */
export function playClip(clip: string): void {
  window.dispatchEvent(new CustomEvent(PLAY_EVENT, { detail: clip }));
}
