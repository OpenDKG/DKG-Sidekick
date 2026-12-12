// SPDX-License-Identifier: GPL-3.0-or-later
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  BookOpen,
  Bot,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  CornerDownRight,
  Crown,
  Download,
  FileText,
  Film,
  Flag,
  Globe,
  Image as ImageIcon,
  Loader2,
  Lock,
  Maximize2,
  MessageSquareText,
  Minimize2,
  Paperclip,
  Pin,
  PinOff,
  Play,
  Plus,
  Search,
  Send,
  Settings2,
  Shield,
  ShieldOff,
  Sparkles,
  Square,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  ActorIdentity,
  ChatGroup,
  GroupJoinRequest,
  GroupMember,
  GroupMessage,
  GroupReport,
  GroupReportReason,
  HandoffRun,
  UiCustomization,
} from '@dkg-mini/shared';
import { daemonApi } from '../../lib/api';
import { groupMessagesIntoSessions, type ChatSessionCluster } from '../../lib/chatSessions';
import { useResolvedModeTheme } from '../../lib/customizationContext';
import { joinOpenDkgP2pRoom, type P2pRoomHandle } from '../../lib/p2pMesh';
import { writeTauriClipboardText } from '../../lib/tauri';
import { cn } from '../../lib/cn';

const LONG_MSG_CHAR_LIMIT = 420;
const LONG_MSG_LINE_LIMIT = 8;
const QUICK_REACTIONS = ['👍', '🔥', '❤️', '👀', '✅'] as const;
const MAX_CHAT_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

function formatBytesShort(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function triggerFileSaveAs(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || 'attachment';
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(file);
  });
}

/** Resize and re-encode a chat photo on canvas (max 1024px, strips EXIF metadata). */
function compressChatImageToDataUrl(file: File): Promise<{ dataUrl: string; name: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format'));
      img.onload = () => {
        const maxDim = 1024;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const webp = canvas.toDataURL('image/webp', 0.82);
        const dataUrl = webp.startsWith('data:image/webp')
          ? webp
          : canvas.toDataURL('image/jpeg', 0.82);
        const baseName = file.name?.trim() || `image-${Date.now()}.webp`;
        resolve({ dataUrl, name: baseName.slice(0, 120) });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function groupInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'G';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

/** Center-crop and resize a chosen image to 128x128 on canvas (also strips EXIF). */
function resizeGroupAvatarToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format'));
      img.onload = () => {
        const size = 128;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable'));
          return;
        }
        const side = Math.min(img.width, img.height);
        const sx = (img.width - side) / 2;
        const sy = (img.height - side) / 2;
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        const webp = canvas.toDataURL('image/webp', 0.84);
        resolve(webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/png'));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

interface ParticipantAccent {
  borderClass: string;
  badgeClass: string;
  handleClass: string;
}

function getParticipantAccent(
  _handle: string,
  kind: 'human' | 'agent',
  role?: GroupMember['role'],
): ParticipantAccent {
  // Visual hierarchy (most prominent → least prominent):
  // 1. Owner (rich violet) → 2. Admin (sky) → 3. Human member (calm slate) → 4. AI Agent (quiet zinc)
  if (role === 'owner') {
    return {
      borderClass: 'border-l-violet-400',
      badgeClass: 'bg-violet-500/25 text-violet-200 border border-violet-400/40',
      handleClass: 'text-violet-300 font-extrabold',
    };
  }
  if (role === 'admin') {
    return {
      borderClass: 'border-l-sky-400/75',
      badgeClass: 'bg-sky-500/18 text-sky-200 border border-sky-400/30',
      handleClass: 'text-sky-300 font-bold',
    };
  }
  if (kind === 'agent') {
    return {
      borderClass: 'border-l-zinc-500/45',
      badgeClass: 'bg-zinc-500/15 text-zinc-400 border border-zinc-500/25',
      handleClass: 'text-zinc-400 font-medium',
    };
  }
  return {
    borderClass: 'border-l-slate-300/55',
    badgeClass: 'bg-slate-400/15 text-slate-200',
    handleClass: 'text-slate-100 font-semibold',
  };
}

function parseHandoffMessage(body: string): { targetHandle?: string; instructions: string } {
  const match = /^Dispatched handoff to\s+(@\S+):\s*([\s\S]*)$/i.exec(body.trim());
  if (match) {
    return { targetHandle: match[1], instructions: match[2].trim() || body };
  }
  return { instructions: body };
}

function extractPrimaryMention(
  body: string,
  members: GroupMember[],
  senderHandle: string,
): string | undefined {
  const lower = body.toLowerCase();
  const senderLower = senderHandle.toLowerCase();
  for (const member of members) {
    const h = member.handle.toLowerCase();
    if (h !== senderLower && lower.includes(h)) {
      return member.handle;
    }
  }
  const regexMatch = /(^|[\s(])(@[a-z0-9][a-z0-9._:/-]{1,48})/i.exec(body);
  if (regexMatch && regexMatch[2]!.toLowerCase() !== senderLower) {
    return regexMatch[2];
  }
  return undefined;
}

function renderBodyWithMentions(text: string): ReactNode {
  const parts = text.split(/(@[a-z0-9][a-z0-9._:/-]{1,48})/gi);
  if (parts.length === 1) return text;
  return parts.map((part, idx) =>
    part.startsWith('@') ? (
      <span
        key={idx}
        className="rounded bg-violet-400/15 px-1 py-0.2 font-semibold text-violet-200"
      >
        {part}
      </span>
    ) : (
      part
    ),
  );
}

function formatTimeShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function getPreviewState(text: string): { isLong: boolean; preview: string; lineCount: number } {
  const lines = text.split(/\r?\n/);
  const lineCount = lines.length;
  const tooManyLines = lineCount > LONG_MSG_LINE_LIMIT;
  const tooManyChars = text.length > LONG_MSG_CHAR_LIMIT;
  if (!tooManyLines && !tooManyChars) {
    return { isLong: false, preview: text, lineCount };
  }
  const sliced = tooManyLines ? lines.slice(0, LONG_MSG_LINE_LIMIT).join('\n') : text;
  const preview =
    sliced.length > LONG_MSG_CHAR_LIMIT ? `${sliced.slice(0, LONG_MSG_CHAR_LIMIT).trimEnd()}…` : `${sliced}…`;
  return { isLong: true, preview, lineCount };
}

function toCollapsedSnippet(text: string, maxLen = 96): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  if (oneLine.length <= maxLen) return oneLine;
  return `${oneLine.slice(0, maxLen).trimEnd()}…`;
}

export interface GroupDiscussionState {
  running: boolean;
  activeAgentHandle?: string;
  turn?: number;
  maxTurns?: number;
}

interface GroupWorkspaceProps {
  groups: ChatGroup[];
  selfIdentity: ActorIdentity;
  contacts: ActorIdentity[];
  localAgents: ActorIdentity[];
  runs: HandoffRun[];
  discussionByGroup: Record<string, GroupDiscussionState>;
  wsEventTick?: number;
  daemonOnline?: boolean;
  customization?: UiCustomization;
  isCompactMode?: boolean;
  onGroupsChanged: () => Promise<void> | void;
  onFocusHandoff?: (itemId: string) => void;
  onSendToHandoff?: (text: string) => void;
}

type GroupSubView = 'chat' | 'members' | 'requests' | 'reports' | 'settings';
type MessageFilter = 'all' | 'handoffs' | 'ai' | 'pinned' | 'mentions';
type MemberFilter = 'all' | 'admins' | 'humans' | 'ai' | 'muted';

const REPORT_REASONS: Array<{ value: GroupReportReason; label: string }> = [
  { value: 'spam', label: 'Spam / Flood' },
  { value: 'harassment', label: 'Harassment / Abuse' },
  { value: 'illegal', label: 'Illegal Content' },
  { value: 'malicious_handoff', label: 'Malicious Handoff' },
  { value: 'other', label: 'Other' },
];

export function GroupWorkspace({
  groups,
  selfIdentity,
  contacts,
  localAgents,
  runs,
  discussionByGroup,
  wsEventTick = 0,
  daemonOnline = true,
  customization,
  isCompactMode = false,
  onGroupsChanged,
  onFocusHandoff,
  onSendToHandoff,
}: GroupWorkspaceProps) {
  const theme = useResolvedModeTheme('group', customization);

  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(() => groups[0]?.id ?? null);
  const [subView, setSubView] = useState<GroupSubView>('chat');
  const [createOpen, setCreateOpen] = useState(() => groups.length === 0);
  const [joinOpen, setJoinOpen] = useState(false);

  // Selected group detail state
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [joinRequests, setJoinRequests] = useState<GroupJoinRequest[]>([]);
  const [reports, setReports] = useState<GroupReport[]>([]);
  const [loadingReports, setLoadingReports] = useState(false);
  const [resolvingReportId, setResolvingReportId] = useState<string | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [, setP2pPeerCount] = useState(0);
  const p2pRoomRef = useRef<P2pRoomHandle | null>(null);

  // Create group form
  const [newName, setNewName] = useState('');
  const [newTopic, setNewTopic] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newVisibility, setNewVisibility] = useState<'private' | 'public'>('private');
  const [newRequireApproval, setNewRequireApproval] = useState(true);
  const [newAllowAgentDiscussion, setNewAllowAgentDiscussion] = useState(true);
  const [newMaxAgentTurns, setNewMaxAgentTurns] = useState(3);
  const [newSlowModeSeconds, setNewSlowModeSeconds] = useState(0);
  const [newMaxMembers, setNewMaxMembers] = useState(250);
  const [newMemberIds, setNewMemberIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);

  // Join-with-intro form
  const [joinCode, setJoinCode] = useState('');
  const [joinHandle, setJoinHandle] = useState('');
  const [joinIntro, setJoinIntro] = useState('');
  const [joinReason, setJoinReason] = useState('');
  const [joining, setJoining] = useState(false);
  const [previewingGroup, setPreviewingGroup] = useState(false);
  const [groupPreview, setGroupPreview] = useState<{
    group: ChatGroup;
    memberCount: number;
    messages: GroupMessage[];
    isMember: boolean;
    locked: boolean;
    readOnly: boolean;
  } | null>(null);

  // Composer + handoff drawer + compact tab/scaling controls
  const [chatText, setChatText] = useState('');
  const [replyTo, setReplyTo] = useState<GroupMessage | null>(null);
  const messageInputRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesScrollRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);
  const lastScrolledGroupIdRef = useRef<string | null>(null);
  const lastSeenMessageIdRef = useRef<string | null>(null);
  const [showJumpLatest, setShowJumpLatest] = useState(false);

  const scrollMessagesToBottom = useCallback((smooth = false) => {
    const el = messagesScrollRef.current;
    if (!el) return;
    stickToBottomRef.current = true;
    setShowJumpLatest(false);
    if (smooth && typeof el.scrollTo === 'function') {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    } else {
      el.scrollTop = el.scrollHeight;
    }
  }, []);

  useEffect(() => {
    const syncHeight = () => {
      const el = messageInputRef.current;
      if (!el) return;
      el.style.height = 'auto';
      el.style.height = `${Math.min(148, Math.max(36, el.scrollHeight))}px`;
    };
    syncHeight();
    const el = messageInputRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => syncHeight());
    ro.observe(el);
    return () => ro.disconnect();
  }, [chatText, selectedGroupId, isCompactMode]);

  useEffect(() => {
    if (!replyTo) return;
    const raf = window.requestAnimationFrame(() => {
      const el = messageInputRef.current;
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      el.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [replyTo]);
  const [sendingMsg, setSendingMsg] = useState(false);
  const [handoffOpen, setHandoffOpen] = useState(false);
  const [handoffTargetId, setHandoffTargetId] = useState('');
  const [handoffText, setHandoffText] = useState('');
  const [dispatchingHandoff, setDispatchingHandoff] = useState(false);
  const [focusReading, setFocusReading] = useState<boolean>(true);
  const [groupPickerOpen, setGroupPickerOpen] = useState(false);
  const [groupSearch, setGroupSearch] = useState('');
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [stagedImage, setStagedImage] = useState<{
    dataUrl: string;
    name: string;
    mime: string;
    size: number;
    isImage: boolean;
  } | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; name?: string } | null>(null);
  const [fileContextMenu, setFileContextMenu] = useState<{
    x: number;
    y: number;
    url: string;
    name: string;
  } | null>(null);
  const [savingWikiMsgId, setSavingWikiMsgId] = useState<string | null>(null);
  const [savedWikiMsgIds, setSavedWikiMsgIds] = useState<Record<string, boolean>>({});
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const chatImageInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isCompactMode) {
      setFocusReading(true);
    }
  }, [isCompactMode]);
  const [expandedMsgIds, setExpandedMsgIds] = useState<Record<string, boolean>>({});
  const [expandedSessionIds, setExpandedSessionIds] = useState<Record<string, boolean>>({});
  const [expandedAiThreadIds, setExpandedAiThreadIds] = useState<Record<string, boolean>>({});
  const [newMsgIds, setNewMsgIds] = useState<Record<string, boolean>>({});
  const knownMsgIdsRef = useRef<Set<string>>(new Set());
  const sessionClustersRef = useRef<ChatSessionCluster[]>([]);
  const [fullBodyIds, setFullBodyIds] = useState<Record<string, boolean>>({});
  const [msgSearch, setMsgSearch] = useState('');
  const [msgFilter, setMsgFilter] = useState<MessageFilter>('all');
  const [threadRootId, setThreadRootId] = useState<string | null>(null);
  const [reportingMsgId, setReportingMsgId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState<GroupReportReason>('spam');
  const [reportDetails, setReportDetails] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);
  const [readerMsg, setReaderMsg] = useState<GroupMessage | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const msgRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Members scaling filter
  const [memberSearch, setMemberSearch] = useState('');
  const [memberFilter, setMemberFilter] = useState<MemberFilter>('all');

  const runGroupAction = useCallback(
    (action: () => Promise<unknown>, fallbackMessage: string): Promise<void> => {
      setErrorMsg(null);
      return Promise.resolve()
        .then(action)
        .then(() => undefined)
        .catch((err) => {
          setErrorMsg(err instanceof Error ? err.message : fallbackMessage);
        });
    },
    [],
  );

  const jumpToMessage = useCallback((messageId: string) => {
    const ownerCluster = sessionClustersRef.current.find((c) =>
      c.messages.some((m) => m.id === messageId),
    );
    if (ownerCluster) {
      setExpandedSessionIds((prev) => ({ ...prev, [ownerCluster.id]: true }));
    }
    setExpandedMsgIds((prev) => ({ ...prev, [messageId]: true }));
    window.requestAnimationFrame(() => {
      const el = msgRefs.current[messageId];
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
    setHighlightedMsgId(messageId);
    setTimeout(() => {
      setHighlightedMsgId((prev) => (prev === messageId ? null : prev));
    }, 1500);
  }, []);

  useEffect(() => {
    if (!readerMsg) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setReaderMsg(null);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [readerMsg]);

  // Add member picker
  const [addActorId, setAddActorId] = useState('');
  const [addingMember, setAddingMember] = useState(false);

  // Simulated / external join request form inside Requests tab
  const [reqOpen, setReqOpen] = useState(false);
  const [reqHandle, setReqHandle] = useState('');
  const [reqIntro, setReqIntro] = useState('');
  const [reqReason, setReqReason] = useState('');

  // Settings form
  const [editName, setEditName] = useState('');
  const [editTopic, setEditTopic] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editVisibility, setEditVisibility] = useState<'private' | 'public'>('private');
  const [editRequireApproval, setEditRequireApproval] = useState(true);
  const [editAllowAgentDiscussion, setEditAllowAgentDiscussion] = useState(true);
  const [editMaxAgentTurns, setEditMaxAgentTurns] = useState(3);
  const [editSlowModeSeconds, setEditSlowModeSeconds] = useState(0);
  const [editMaxMembers, setEditMaxMembers] = useState(250);
  const [savingSettings, setSavingSettings] = useState(false);

  const activeGroup = useMemo(
    () => groups.find((g) => g.id === selectedGroupId) ?? groups[0] ?? null,
    [groups, selectedGroupId],
  );

  useEffect(() => {
    if (!selectedGroupId && groups.length > 0) {
      setSelectedGroupId(groups[0].id);
      setCreateOpen(false);
    } else if (selectedGroupId && !groups.some((g) => g.id === selectedGroupId)) {
      setSelectedGroupId(groups[0]?.id ?? null);
    }
  }, [groups, selectedGroupId]);

  const loadGroupDetail = useCallback(async (groupId: string) => {
    if (!daemonOnline) return;
    setLoadingDetail(true);
    try {
      const detail = await daemonApi.getGroup(groupId);
      setMessages(detail.messages);
      setJoinRequests(detail.joinRequests);
      setHasMoreMessages((detail.group.messageCount ?? detail.messages.length) > detail.messages.length);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load group');
    } finally {
      setLoadingDetail(false);
    }
  }, [daemonOnline]);

  const loadGroupReports = useCallback(async (groupId: string) => {
    if (!daemonOnline || typeof daemonApi.getGroupReports !== 'function') return;
    setLoadingReports(true);
    try {
      const res = await daemonApi.getGroupReports(groupId).catch(() => ({ reports: [] as GroupReport[] }));
      setReports(Array.isArray(res?.reports) ? res.reports : []);
    } finally {
      setLoadingReports(false);
    }
  }, [daemonOnline]);

  const handleLoadOlderMessages = async () => {
    if (!activeGroup || loadingOlder || messages.length === 0) return;
    const oldest = messages[0]?.createdAt;
    if (!oldest) return;
    setLoadingOlder(true);
    setErrorMsg(null);
    try {
      const res = await daemonApi.getGroupMessages(activeGroup.id, { limit: 100, before: oldest });
      const older = res.messages ?? [];
      setMessages((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        const merged = [...older.filter((m) => !seen.has(m.id)), ...prev];
        return merged;
      });
      setHasMoreMessages(Boolean(res.hasMore));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load older messages');
    } finally {
      setLoadingOlder(false);
    }
  };

  useEffect(() => {
    if (!activeGroup) {
      setMessages([]);
      setJoinRequests([]);
      setReports([]);
      setHasMoreMessages(false);
      return;
    }
    setEditName(activeGroup.name);
    setEditTopic(activeGroup.topic ?? '');
    setEditDesc(activeGroup.description ?? '');
    setEditVisibility(activeGroup.visibility ?? 'private');
    setEditRequireApproval(activeGroup.requireJoinApproval);
    setEditAllowAgentDiscussion(activeGroup.allowAgentDiscussion);
    setEditMaxAgentTurns(activeGroup.maxAgentTurns);
    setEditSlowModeSeconds(activeGroup.slowModeSeconds ?? 0);
    setEditMaxMembers(activeGroup.maxMembers ?? 250);
    setExpandedMsgIds({});
    setFullBodyIds({});
    setThreadRootId(null);
    setReportingMsgId(null);
    void loadGroupDetail(activeGroup.id);
  }, [activeGroup?.id, wsEventTick, loadGroupDetail]);

  // Direct WebRTC P2P realtime room (zero Cloudflare Worker quota for live messages)
  useEffect(() => {
    if (!activeGroup?.id) {
      p2pRoomRef.current?.leave();
      p2pRoomRef.current = null;
      setP2pPeerCount(0);
      return;
    }
    const handle = joinOpenDkgP2pRoom({
      roomId: activeGroup.id,
      onPeersChange: (peers) => setP2pPeerCount(peers.length),
      onChat: (msg) => {
        if (msg.roomId !== activeGroup.id) return;
        setMessages((prev) => {
          if (
            prev.some(
              (m) =>
                m.id === msg.id ||
                (m.body === msg.body &&
                  Math.abs(Date.parse(m.createdAt) - Date.parse(msg.createdAt)) < 3000),
            )
          ) {
            return prev;
          }
          const incoming: GroupMessage = {
            id: msg.id,
            groupId: activeGroup.id,
            senderActorId: msg.senderId,
            senderHandle: msg.senderHandle,
            senderDisplayName: msg.senderName,
            senderKind: msg.senderKind === 'system' ? 'human' : msg.senderKind,
            body: msg.body,
            createdAt: msg.createdAt,
            kind: msg.kind === 'handoff' ? 'handoff' : 'chat',
            pinned: false,
            reactions: {},
          };
          return [...prev, incoming];
        });
      },
    });
    p2pRoomRef.current = handle;
    return () => {
      handle.leave();
      if (p2pRoomRef.current === handle) p2pRoomRef.current = null;
    };
  }, [activeGroup?.id]);

  const myMember = useMemo(
    () => activeGroup?.members.find((m) => m.actorId === selfIdentity.actorId) ?? null,
    [activeGroup, selfIdentity.actorId],
  );
  const isOwner = myMember?.role === 'owner' || activeGroup?.ownerActorId === selfIdentity.actorId;
  const isAdmin = isOwner || myMember?.role === 'admin';
  const isMember = Boolean(myMember) || isOwner;
  const groupVisibility: 'private' | 'public' = activeGroup?.visibility ?? 'private';
  const isPrivateLocked = Boolean(activeGroup) && groupVisibility === 'private' && !isMember;
  const isPublicReadOnly = Boolean(activeGroup) && groupVisibility === 'public' && !isMember;

  useEffect(() => {
    if (activeGroup && isAdmin && subView === 'reports') {
      void loadGroupReports(activeGroup.id);
    }
  }, [activeGroup?.id, isAdmin, subView, loadGroupReports]);

  const groupAgents = useMemo(
    () => (activeGroup?.members ?? []).filter((m) => m.kind === 'agent'),
    [activeGroup],
  );

  useEffect(() => {
    if (groupAgents.length > 0 && !groupAgents.some((a) => a.actorId === handoffTargetId)) {
      setHandoffTargetId(groupAgents[0].actorId);
    }
  }, [groupAgents, handoffTargetId]);

  const allCandidates = useMemo(() => {
    const map = new Map<string, ActorIdentity>();
    for (const a of [...contacts.filter((c) => !c.blocked), ...localAgents.filter((a) => !a.blocked)]) {
      if (a.actorId !== selfIdentity.actorId) {
        map.set(a.actorId, a);
      }
    }
    return Array.from(map.values());
  }, [contacts, localAgents, selfIdentity.actorId]);

  const addableCandidates = useMemo(() => {
    if (!activeGroup) return allCandidates;
    const memberIds = new Set(activeGroup.members.map((m) => m.actorId));
    return allCandidates.filter((c) => !memberIds.has(c.actorId));
  }, [activeGroup, allCandidates]);

  useEffect(() => {
    if (addableCandidates.length > 0 && !addableCandidates.some((c) => c.actorId === addActorId)) {
      setAddActorId(addableCandidates[0].actorId);
    }
  }, [addableCandidates, addActorId]);

  const pinnedMessage = useMemo(() => {
    if (!activeGroup?.pinnedMessageId) return null;
    return messages.find((m) => m.id === activeGroup.pinnedMessageId) ?? null;
  }, [activeGroup?.pinnedMessageId, messages]);

  const discussionState = activeGroup ? discussionByGroup[activeGroup.id] : undefined;

  const replyCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const msg of messages) {
      if (msg.replyToMessageId) {
        counts[msg.replyToMessageId] = (counts[msg.replyToMessageId] ?? 0) + 1;
      }
    }
    return counts;
  }, [messages]);

  const threadRootByMsgId = useMemo(() => {
    const byId = new Map(messages.map((m) => [m.id, m]));
    const cache = new Map<string, string>();
    const findRoot = (id: string): string => {
      const cached = cache.get(id);
      if (cached) return cached;
      let cur = byId.get(id);
      const seen = new Set<string>([id]);
      while (cur?.replyToMessageId && byId.has(cur.replyToMessageId) && !seen.has(cur.replyToMessageId)) {
        seen.add(cur.replyToMessageId);
        cur = byId.get(cur.replyToMessageId);
      }
      const rootId = cur?.id ?? id;
      cache.set(id, rootId);
      return rootId;
    };
    const mapping: Record<string, string> = {};
    for (const msg of messages) {
      mapping[msg.id] = findRoot(msg.id);
    }
    return mapping;
  }, [messages]);

  const threadMemberCountByRoot = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const msg of messages) {
      if (msg.kind === 'system') continue;
      const root = threadRootByMsgId[msg.id] ?? msg.id;
      counts[root] = (counts[root] ?? 0) + 1;
    }
    return counts;
  }, [messages, threadRootByMsgId]);

  const visibleMessages = useMemo(() => {
    const q = msgSearch.trim().toLowerCase();
    const selfHandleLower = selfIdentity.handle.toLowerCase();
    return messages.filter((msg) => {
      if (threadRootId) {
        if ((threadRootByMsgId[msg.id] ?? msg.id) !== threadRootId) return false;
      }
      if (msgFilter !== 'all') {
        if (msg.kind === 'system') return false;
        if (msgFilter === 'handoffs' && msg.kind !== 'handoff') return false;
        if (msgFilter === 'ai' && msg.senderKind !== 'agent') return false;
        if (msgFilter === 'pinned' && !msg.pinned && msg.id !== activeGroup?.pinnedMessageId) {
          return false;
        }
        if (msgFilter === 'mentions' && !msg.body.toLowerCase().includes(selfHandleLower)) {
          return false;
        }
      }
      if (q) {
        return (
          msg.body.toLowerCase().includes(q) ||
          msg.senderHandle.toLowerCase().includes(q) ||
          msg.senderDisplayName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [messages, msgSearch, msgFilter, threadRootId, threadRootByMsgId, selfIdentity.handle, activeGroup?.pinnedMessageId]);

  const activeGroupKey = activeGroup?.id ?? null;
  const newestVisibleMsg = visibleMessages[visibleMessages.length - 1];
  const newestVisibleMsgId = newestVisibleMsg?.id ?? null;
  const newestVisibleSenderId = newestVisibleMsg?.senderActorId ?? null;

  useEffect(() => {
    if (subView !== 'chat' || !activeGroupKey) return;
    const switchedGroup = lastScrolledGroupIdRef.current !== activeGroupKey;
    const hasNewMessage = newestVisibleMsgId !== null && newestVisibleMsgId !== lastSeenMessageIdRef.current;

    if (switchedGroup && visibleMessages.length > 0) {
      lastScrolledGroupIdRef.current = activeGroupKey;
      lastSeenMessageIdRef.current = newestVisibleMsgId;
      knownMsgIdsRef.current = new Set(visibleMessages.map((m) => m.id));
      setNewMsgIds({});
      const raf = window.requestAnimationFrame(() => scrollMessagesToBottom(false));
      return () => window.cancelAnimationFrame(raf);
    }

    if (hasNewMessage) {
      lastSeenMessageIdRef.current = newestVisibleMsgId;
      const incoming = visibleMessages.filter(
        (m) =>
          m.kind !== 'system' &&
          m.senderActorId !== selfIdentity.actorId &&
          !knownMsgIdsRef.current.has(m.id),
      );
      if (incoming.length > 0) {
        setNewMsgIds((prev) => {
          const next = { ...prev };
          for (const m of incoming) next[m.id] = true;
          return next;
        });
      }
      for (const m of visibleMessages) knownMsgIdsRef.current.add(m.id);
      const sentByMe = newestVisibleSenderId === selfIdentity.actorId;
      if (sentByMe) {
        setNewMsgIds({});
      }
      if (stickToBottomRef.current || sentByMe) {
        const raf = window.requestAnimationFrame(() => scrollMessagesToBottom(true));
        return () => window.cancelAnimationFrame(raf);
      }
      setShowJumpLatest(true);
    }
    return undefined;
  }, [
    subView,
    activeGroupKey,
    visibleMessages.length,
    newestVisibleMsgId,
    newestVisibleSenderId,
    selfIdentity.actorId,
    scrollMessagesToBottom,
  ]);

  const visibleNonSystemIds = useMemo(
    () => visibleMessages.filter((m) => m.kind !== 'system').map((m) => m.id),
    [visibleMessages],
  );
  // Zero-spam AI Discussion folding: agent replies attached to a root message stay
  // folded inside a collapsible AI Discussion drawer right underneath that root message.
  const { aiThreadByRootId, feedMessages } = useMemo(() => {
    const byRoot: Record<string, GroupMessage[]> = {};
    const visibleIdSet = new Set(visibleMessages.map((m) => m.id));
    const shouldFold = !threadRootId && !msgSearch.trim() && msgFilter === 'all';
    if (!shouldFold) {
      return { aiThreadByRootId: byRoot, feedMessages: visibleMessages };
    }
    const foldedIds = new Set<string>();
    for (const m of visibleMessages) {
      if (m.senderKind === 'agent' && m.replyToMessageId && visibleIdSet.has(m.replyToMessageId)) {
        const rootId = threadRootByMsgId[m.id] ?? m.replyToMessageId;
        if (rootId !== m.id && visibleIdSet.has(rootId)) {
          (byRoot[rootId] ??= []).push(m);
          foldedIds.add(m.id);
        }
      }
    }
    return {
      aiThreadByRootId: byRoot,
      feedMessages: visibleMessages.filter((m) => !foldedIds.has(m.id)),
    };
  }, [visibleMessages, threadRootId, msgSearch, msgFilter, threadRootByMsgId]);

  const sessionClusters = useMemo(
    () => groupMessagesIntoSessions(feedMessages),
    [feedMessages],
  );
  sessionClustersRef.current = sessionClusters;
  const forceExpandSessions =
    Boolean(msgSearch.trim()) || msgFilter !== 'all' || Boolean(threadRootId);
  const allVisibleExpanded =
    visibleNonSystemIds.length > 0 && visibleNonSystemIds.every((id) => Boolean(expandedMsgIds[id]));

  const filteredMembers = useMemo(() => {
    const members = activeGroup?.members ?? [];
    const q = memberSearch.trim().toLowerCase();
    return members.filter((m) => {
      if (memberFilter === 'admins' && m.role !== 'owner' && m.role !== 'admin') return false;
      if (memberFilter === 'humans' && m.kind !== 'human') return false;
      if (memberFilter === 'ai' && m.kind !== 'agent') return false;
      if (memberFilter === 'muted' && !m.muted) return false;
      if (q) {
        return (
          m.handle.toLowerCase().includes(q) ||
          m.displayName.toLowerCase().includes(q) ||
          m.role.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [activeGroup?.members, memberSearch, memberFilter]);

  const handleSubmitReport = async (msg: GroupMessage) => {
    if (!activeGroup || submittingReport) return;
    setSubmittingReport(true);
    setErrorMsg(null);
    try {
      await daemonApi.reportGroupMessage(activeGroup.id, {
        messageId: msg.id,
        targetActorId: msg.senderActorId,
        reason: reportReason,
        details: reportDetails.trim() || undefined,
      });
      setReportingMsgId(null);
      setReportDetails('');
      await onGroupsChanged();
      if (isAdmin) {
        void loadGroupReports(activeGroup.id);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to submit report');
    } finally {
      setSubmittingReport(false);
    }
  };

  const handleResolveReport = async (
    reportId: string,
    action: 'dismiss' | 'delete_message' | 'mute' | 'ban',
  ) => {
    if (!activeGroup || resolvingReportId) return;
    setResolvingReportId(reportId);
    setErrorMsg(null);
    try {
      await daemonApi.resolveGroupReport(activeGroup.id, reportId, { action });
      await onGroupsChanged();
      await loadGroupDetail(activeGroup.id);
      await loadGroupReports(activeGroup.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to resolve report');
    } finally {
      setResolvingReportId(null);
    }
  };

  const handleDeleteMessage = async (msgId: string) => {
    if (!activeGroup) return;
    setErrorMsg(null);
    try {
      await daemonApi.deleteGroupMessage(activeGroup.id, msgId);
      setMessages((prev) => prev.filter((m) => m.id !== msgId));
      await onGroupsChanged();
      await loadGroupDetail(activeGroup.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete message');
    }
  };

  const handleCreateGroup = async () => {
    if (!newName.trim() || creating) return;
    setCreating(true);
    setErrorMsg(null);
    try {
      const { group } = await daemonApi.createGroup({
        name: newName.trim(),
        description: newDesc.trim() || undefined,
        topic: newTopic.trim() || undefined,
        visibility: newVisibility,
        requireJoinApproval: newRequireApproval,
        allowAgentDiscussion: newAllowAgentDiscussion,
        maxAgentTurns: newMaxAgentTurns,
        slowModeSeconds: newSlowModeSeconds,
        maxMembers: newMaxMembers,
        memberActorIds: newMemberIds,
      });
      setNewName('');
      setNewTopic('');
      setNewDesc('');
      setNewVisibility('private');
      setNewMemberIds([]);
      setCreateOpen(false);
      setSelectedGroupId(group.id);
      setSubView('chat');
      await onGroupsChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create group');
    } finally {
      setCreating(false);
    }
  };

  const handlePreviewByCode = async () => {
    if (!joinCode.trim() || previewingGroup) return;
    setPreviewingGroup(true);
    setErrorMsg(null);
    try {
      const res = await daemonApi.previewGroup(joinCode.trim());
      setGroupPreview(res);
    } catch (err) {
      setGroupPreview(null);
      setErrorMsg(err instanceof Error ? err.message : 'Could not find group for that invite code');
    } finally {
      setPreviewingGroup(false);
    }
  };

  const handleJoinByCode = async () => {
    if (!joinCode.trim() || !joinIntro.trim() || !joinReason.trim() || joining) return;
    setJoining(true);
    setErrorMsg(null);
    try {
      const res = await daemonApi.joinGroupByCode({
        inviteCode: joinCode.trim(),
        requesterHandle: joinHandle.trim() || selfIdentity.handle,
        requesterDisplayName: joinHandle.trim() || selfIdentity.displayName,
        intro: joinIntro.trim(),
        reason: joinReason.trim(),
      });
      setJoinCode('');
      setJoinIntro('');
      setJoinReason('');
      setJoinOpen(false);
      setSelectedGroupId(res.group.id);
      setSubView(res.request.status === 'pending' ? 'requests' : 'chat');
      await onGroupsChanged();
      await loadGroupDetail(res.group.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to submit join request');
    } finally {
      setJoining(false);
    }
  };

  const handleStageChatImageFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_CHAT_FILE_BYTES) {
      setErrorMsg('File exceeds the 10 MB limit');
      return;
    }
    setErrorMsg(null);
    try {
      if (file.type.startsWith('image/')) {
        const prepared = await compressChatImageToDataUrl(file);
        setStagedImage({
          dataUrl: prepared.dataUrl,
          name: prepared.name,
          mime: file.type || 'image/webp',
          size: file.size,
          isImage: true,
        });
      } else {
        const dataUrl = await readFileAsDataUrl(file);
        setStagedImage({
          dataUrl,
          name: (file.name || 'attachment').slice(0, 160),
          mime: file.type || 'application/octet-stream',
          size: file.size,
          isImage: false,
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to process attachment');
    }
  };

  const openFileSaveContextMenu = (e: ReactMouseEvent, url: string, name: string) => {
    e.preventDefault();
    e.stopPropagation();
    setFileContextMenu({ x: e.clientX, y: e.clientY, url, name });
  };

  const handlePickChatImage = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    await handleStageChatImageFile(file);
  };

  const handleComposerPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void handleStageChatImageFile(file);
          return;
        }
      }
    }
  };

  const handleToggleReaction = async (msgId: string, emoji: string) => {
    if (!activeGroup) return;
    try {
      const res = await daemonApi.toggleGroupMessageReaction(activeGroup.id, msgId, emoji);
      setMessages((prev) => prev.map((m) => (m.id === res.message.id ? res.message : m)));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to toggle reaction');
    }
  };

  const handleSendMessage = async () => {
    if (!activeGroup || (!chatText.trim() && !stagedImage) || sendingMsg) return;
    setSendingMsg(true);
    setErrorMsg(null);
    try {
      const res = await daemonApi.sendGroupMessage(activeGroup.id, {
        body: chatText.trim(),
        ...(stagedImage
          ? stagedImage.isImage
            ? { imageUrl: stagedImage.dataUrl, imageName: stagedImage.name }
            : {
                attachmentUrl: stagedImage.dataUrl,
                attachmentName: stagedImage.name,
                attachmentMime: stagedImage.mime,
                attachmentSize: stagedImage.size,
              }
          : {}),
        replyToMessageId: replyTo?.id,
      });
      setChatText('');
      if (messageInputRef.current) {
        messageInputRef.current.style.height = '34px';
      }
      setStagedImage(null);
      setReplyTo(null);
      stickToBottomRef.current = true;
      setMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message],
      );
      p2pRoomRef.current?.sendChat({
        id: res.message.id,
        roomId: activeGroup.id,
        senderId: selfIdentity.actorId,
        senderName: selfIdentity.displayName || selfIdentity.handle,
        senderHandle: selfIdentity.handle,
        senderKind: selfIdentity.kind,
        body: res.message.body,
        createdAt: res.message.createdAt,
      });
      await onGroupsChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to send message');
    } finally {
      setSendingMsg(false);
    }
  };

  const handleDispatchGroupHandoff = async () => {
    if (!activeGroup || !handoffTargetId || !handoffText.trim() || dispatchingHandoff) return;
    setDispatchingHandoff(true);
    setErrorMsg(null);
    try {
      const res = await daemonApi.dispatchGroupHandoff(activeGroup.id, {
        targetActorId: handoffTargetId,
        instructions: handoffText.trim(),
      });
      setHandoffText('');
      setHandoffOpen(false);
      setMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message],
      );
      await onGroupsChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to dispatch handoff');
    } finally {
      setDispatchingHandoff(false);
    }
  };

  const handleSubmitLocalRequest = async () => {
    if (!activeGroup || !reqIntro.trim() || !reqReason.trim()) return;
    setErrorMsg(null);
    try {
      await daemonApi.submitGroupJoinRequest(activeGroup.id, {
        requesterHandle: reqHandle.trim() || '@applicant',
        requesterDisplayName: reqHandle.trim() || 'Applicant',
        intro: reqIntro.trim(),
        reason: reqReason.trim(),
      });
      setReqHandle('');
      setReqIntro('');
      setReqReason('');
      setReqOpen(false);
      await onGroupsChanged();
      await loadGroupDetail(activeGroup.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to submit request');
    }
  };

  const handleUploadGroupAvatar = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeGroup || !isAdmin) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Please select an image file (PNG, JPG, WebP, or GIF).');
      return;
    }
    setAvatarUploading(true);
    setErrorMsg(null);
    try {
      const dataUrl = await resizeGroupAvatarToDataUrl(file);
      await daemonApi.updateGroup(activeGroup.id, { avatarUrl: dataUrl });
      await onGroupsChanged();
      await loadGroupDetail(activeGroup.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update group picture');
    } finally {
      setAvatarUploading(false);
    }
  };

  const handleSaveMsgToWiki = async (msg: GroupMessage) => {
    if (!activeGroup) return;
    setSavingWikiMsgId(msg.id);
    setErrorMsg(null);
    try {
      const authorLabel =
        msg.senderKind === 'agent'
          ? `${msg.senderHandle} (AI Agent)`
          : msg.senderHandle;
      const bodyWithContext = [
        `> From group **${activeGroup.name}** · ${authorLabel}`,
        '',
        msg.body,
      ].join('\n');
      const res = await daemonApi.promoteToWiki({
        title: `${activeGroup.name}: ${msg.body.trim().slice(0, 64)}`,
        body: bodyWithContext,
        mode: 'group',
      });
      if (!res.ok) {
        setErrorMsg(res.error || 'Could not save message to DKG-Workspace');
        return;
      }
      setSavedWikiMsgIds((prev) => ({ ...prev, [msg.id]: true }));
      setTimeout(() => {
        setSavedWikiMsgIds((prev) => {
          const next = { ...prev };
          delete next[msg.id];
          return next;
        });
      }, 2600);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save to DKG-Workspace');
    } finally {
      setSavingWikiMsgId(null);
    }
  };

  const filteredGroupsForPicker = useMemo(() => {
    const q = groupSearch.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        (g.topic ?? '').toLowerCase().includes(q) ||
        (g.description ?? '').toLowerCase().includes(q),
    );
  }, [groups, groupSearch]);

  const useGroupDropdown = groups.length >= 4;

  return (
    <div className="flex min-w-0 flex-col gap-2.5 select-text">
      {/* Top Group Selector & Quick Actions (pill tabs for <=3 groups, searchable dropdown for 4+/10+ groups) */}
      {!focusReading && (
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          {useGroupDropdown ? (
            <div className="relative min-w-0 flex-1">
              <button
                type="button"
                data-testid="group-switcher-dropdown"
                onClick={() => setGroupPickerOpen((o) => !o)}
                className="inline-flex w-full max-w-[230px] cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold transition"
                style={{
                  background: 'var(--surface-card)',
                  border: `1px solid ${theme.accentHex}55`,
                  color: 'var(--text-primary)',
                }}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  {activeGroup?.avatarUrl ? (
                    <img
                      src={activeGroup.avatarUrl}
                      alt=""
                      className="h-4 w-4 shrink-0 rounded-md object-cover"
                    />
                  ) : (
                    <span
                      className="flex h-4 w-4 shrink-0 items-center justify-center rounded-md text-[8px] font-bold text-white"
                      style={{ background: theme.accentHex }}
                    >
                      {activeGroup ? groupInitials(activeGroup.name) : 'G'}
                    </span>
                  )}
                  <span className="truncate">{activeGroup?.name ?? 'Select group'}</span>
                  <span className="font-mono-axiom shrink-0 rounded bg-white/[0.08] px-1 text-[9px] text-[var(--text-muted)]">
                    {groups.length}
                  </span>
                </span>
                <ChevronDown
                  size={12}
                  className={cn('shrink-0 transition-transform', groupPickerOpen && 'rotate-180')}
                />
              </button>

              {groupPickerOpen && (
                <div
                  className="absolute left-0 top-9 z-40 w-[260px] rounded-2xl p-2 shadow-2xl backdrop-blur-2xl"
                  style={{
                    background: 'var(--surface-popover)',
                    border: `1px solid ${theme.accentHex}55`,
                  }}
                >
                  <div className="relative mb-1.5">
                    <Search
                      size={11}
                      className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                    />
                    <input
                      type="text"
                      value={groupSearch}
                      onChange={(e) => setGroupSearch(e.target.value)}
                      placeholder={`Search ${groups.length} groups…`}
                      className="w-full rounded-xl border border-white/10 bg-[var(--surface-input)] py-1 pr-2 pl-7 text-[11px] text-[var(--text-primary)] focus:outline-none"
                    />
                  </div>
                  <div className="cozy-scroll max-h-[220px] space-y-0.5 overflow-y-auto">
                    {filteredGroupsForPicker.map((grp) => {
                      const active = grp.id === activeGroup?.id;
                      return (
                        <button
                          key={grp.id}
                          type="button"
                          onClick={() => {
                            setSelectedGroupId(grp.id);
                            setGroupPickerOpen(false);
                            setGroupSearch('');
                            setCreateOpen(false);
                            setJoinOpen(false);
                          }}
                          className={cn(
                            'flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2 py-1.5 text-left text-[11px] transition',
                            active ? 'font-bold' : 'hover:bg-white/[0.06]',
                          )}
                          style={
                            active
                              ? { background: theme.softTintRgba, color: theme.accentHex }
                              : { color: 'var(--text-primary)' }
                          }
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            {grp.avatarUrl ? (
                              <img
                                src={grp.avatarUrl}
                                alt=""
                                className="h-5 w-5 shrink-0 rounded-lg object-cover"
                              />
                            ) : (
                              <span
                                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-lg text-[9px] font-bold text-white"
                                style={{ background: theme.accentHex }}
                              >
                                {groupInitials(grp.name)}
                              </span>
                            )}
                            <span className="min-w-0 truncate">{grp.name}</span>
                          </span>
                          <span className="flex shrink-0 items-center gap-1">
                            <span className="font-mono-axiom text-[9px] text-[var(--text-muted)]">
                              {grp.members.length}
                            </span>
                            {grp.pendingRequestCount > 0 && (
                              <span className="rounded-full bg-amber-400 px-1 text-[8.5px] font-bold text-slate-950">
                                {grp.pendingRequestCount}
                              </span>
                            )}
                          </span>
                        </button>
                      );
                    })}
                    {filteredGroupsForPicker.length === 0 && (
                      <p className="px-2 py-2 text-center text-[10px] text-[var(--text-muted)]">
                        No matching groups
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
              {groups.map((grp) => {
                const active = grp.id === activeGroup?.id;
                return (
                  <button
                    key={grp.id}
                    type="button"
                    onClick={() => {
                      setSelectedGroupId(grp.id);
                      setCreateOpen(false);
                      setJoinOpen(false);
                    }}
                    className={cn(
                      'inline-flex max-w-[160px] cursor-pointer items-center gap-1.5 rounded-xl px-2.5 py-1 text-[11px] font-semibold transition',
                      active ? 'text-white' : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.1]',
                    )}
                    style={
                      active
                        ? { background: `linear-gradient(135deg, ${theme.accentHex}, ${theme.secondaryHex})` }
                        : undefined
                    }
                  >
                    {grp.avatarUrl ? (
                      <img
                        src={grp.avatarUrl}
                        alt=""
                        className="h-3.5 w-3.5 shrink-0 rounded object-cover"
                      />
                    ) : (
                      <Users size={11} className="shrink-0" />
                    )}
                    <span className="truncate">{grp.name}</span>
                    {grp.pendingRequestCount > 0 && (
                      <span className="rounded-full bg-amber-400 px-1 text-[9px] font-bold text-slate-950">
                        {grp.pendingRequestCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setJoinOpen((v) => !v);
                setCreateOpen(false);
              }}
              className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-white/10 bg-white/[0.05] px-2 py-1 text-[10px] font-semibold text-slate-200 hover:bg-white/[0.1]"
            >
              <UserCheck size={11} />
              <span>Join</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCreateOpen((v) => !v);
                setJoinOpen(false);
              }}
              className="inline-flex cursor-pointer items-center gap-1 rounded-xl px-2.5 py-1 text-[10px] font-bold text-slate-950"
              style={{ background: `linear-gradient(135deg, ${theme.accentHex}, ${theme.secondaryHex})` }}
            >
              <Plus size={11} />
              <span>New Group</span>
            </button>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="select-text cursor-text flex items-center justify-between gap-2 rounded-xl border border-rose-400/35 bg-rose-500/12 px-2.5 py-1.5 text-[11px] text-rose-200">
          <span className="min-w-0 flex-1 break-words">{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="shrink-0 cursor-pointer text-[10px] font-semibold text-rose-300 hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Join Group via Invite Code + Intro + Reason */}
      {joinOpen && (
        <div
          className="rounded-2xl p-3 space-y-2"
          style={{ background: 'var(--surface-card)', border: '1px solid var(--border-subtle)' }}
        >
          <p className="text-xs font-bold text-[var(--text-primary)]">
            Request to Join a Group
          </p>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={joinCode}
              onChange={(e) => {
                setJoinCode(e.target.value);
                setGroupPreview(null);
              }}
              placeholder="Invite code (GRP-...)"
              className="min-w-0 flex-1 rounded-xl bg-[var(--surface-card)] px-2.5 py-1.5 text-[11px] text-white border border-white/10 focus:outline-none"
            />
            <button
              type="button"
              disabled={!joinCode.trim() || previewingGroup}
              onClick={() => void handlePreviewByCode()}
              className="shrink-0 cursor-pointer rounded-xl border border-white/15 bg-white/[0.07] px-2.5 py-1.5 text-[10.5px] font-semibold text-slate-200 hover:bg-white/[0.14] disabled:opacity-40"
            >
              {previewingGroup ? 'Checking…' : 'Preview'}
            </button>
          </div>
          {groupPreview && (
            <div className="rounded-xl border border-white/10 bg-black/25 p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[11.5px] font-bold text-white">
                  {groupPreview.group.name}
                </span>
                <span
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[9.5px] font-bold',
                    groupPreview.group.visibility === 'public'
                      ? 'bg-emerald-400/15 text-emerald-300'
                      : 'bg-slate-400/15 text-slate-300',
                  )}
                >
                  {groupPreview.group.visibility === 'public' ? <Globe size={9} /> : <Lock size={9} />}
                  <span>{groupPreview.group.visibility === 'public' ? 'Public' : 'Private'}</span>
                </span>
              </div>
              {groupPreview.group.description && (
                <p className="text-[10.5px] text-slate-300">{groupPreview.group.description}</p>
              )}
              <p className="font-mono-axiom text-[9.5px] text-slate-400">
                {groupPreview.memberCount} members
              </p>
              {groupPreview.locked ? (
                <div className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1.5 text-[10px] text-slate-300">
                  <Lock size={11} className="shrink-0 text-amber-300" />
                  <span>Private group — only approved members can view messages. Request to join below.</span>
                </div>
              ) : (
                <div className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-white/10 bg-black/25 p-2">
                  <p className="text-[9.5px] font-semibold uppercase tracking-wider text-emerald-300/80">
                    Public Preview ({groupPreview.messages.length} recent messages)
                  </p>
                  {groupPreview.messages.length === 0 ? (
                    <p className="text-[10px] text-slate-400">No messages yet.</p>
                  ) : (
                    groupPreview.messages.slice(-6).map((m) => (
                      <div key={m.id} className="text-[10px] leading-snug text-slate-200">
                        <span className="font-semibold text-sky-300">{m.senderHandle}:</span>{' '}
                        <span className="text-slate-300">{m.body.slice(0, 140)}</span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
          <input
            type="text"
            value={joinHandle}
            onChange={(e) => setJoinHandle(e.target.value)}
            placeholder={`Handle (${selfIdentity.handle})`}
            className="w-full rounded-xl bg-[var(--surface-card)] px-2.5 py-1.5 text-[11px] text-white border border-white/10 focus:outline-none"
          />
          <input
            type="text"
            value={joinIntro}
            onChange={(e) => setJoinIntro(e.target.value)}
            placeholder="Who you are & background (required)…"
            className="w-full rounded-xl bg-[var(--surface-card)] px-2.5 py-1.5 text-[11px] text-white border border-white/10 focus:outline-none"
          />
          <textarea
            rows={2}
            value={joinReason}
            onChange={(e) => setJoinReason(e.target.value)}
            placeholder="Why you want to join this group (required)…"
            className="w-full resize-none rounded-xl bg-[var(--surface-card)] px-2.5 py-1.5 text-[11px] text-white border border-white/10 focus:outline-none"
          />
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setJoinOpen(false)}
              className="cursor-pointer rounded-xl px-2.5 py-1 text-[11px] text-slate-300 hover:bg-white/[0.06]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={joining || !joinCode.trim() || !joinIntro.trim() || !joinReason.trim()}
              onClick={() => void handleJoinByCode()}
              className="cursor-pointer rounded-xl px-3 py-1 text-[11px] font-bold text-slate-950 disabled:opacity-40"
              style={{ background: `linear-gradient(135deg, ${theme.accentHex}, ${theme.secondaryHex})` }}
            >
              {joining ? 'Sending…' : 'Send Join Request'}
            </button>
          </div>
        </div>
      )}

      {/* Create Group Form */}
      {createOpen && (
        <div
          className="rounded-2xl p-3 space-y-2"
          style={{ background: 'var(--surface-card)', border: `1px solid ${theme.accentHex}44` }}
        >
          <p className="text-xs font-bold text-[var(--text-primary)]">Create New Group</p>
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Group name (e.g. Core Builders)…"
            className="w-full rounded-xl bg-[var(--surface-card)] px-2.5 py-1.5 text-[11px] text-white border border-white/10 focus:outline-none"
          />
          <input
            type="text"
            value={newTopic}
            onChange={(e) => setNewTopic(e.target.value)}
            placeholder="Topic / focus (optional)…"
            className="w-full rounded-xl bg-[var(--surface-card)] px-2.5 py-1.5 text-[11px] text-white border border-white/10 focus:outline-none"
          />
          <input
            type="text"
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="Short description (optional)…"
            className="w-full rounded-xl bg-[var(--surface-card)] px-2.5 py-1.5 text-[11px] text-white border border-white/10 focus:outline-none"
          />

          {allCandidates.length > 0 && (
            <div className="space-y-1">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Include people & AI agents
              </p>
              <div className="flex flex-wrap gap-1">
                {allCandidates.map((actor) => {
                  const selected = newMemberIds.includes(actor.actorId);
                  return (
                    <button
                      key={actor.actorId}
                      type="button"
                      onClick={() =>
                        setNewMemberIds((prev) =>
                          prev.includes(actor.actorId)
                            ? prev.filter((id) => id !== actor.actorId)
                            : [...prev, actor.actorId],
                        )
                      }
                      className={cn(
                        'inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-semibold border transition',
                        selected
                          ? 'border-teal-400/60 bg-teal-400/20 text-teal-200'
                          : 'border-white/10 bg-white/[0.04] text-slate-300',
                      )}
                    >
                      {actor.kind === 'agent' && <Bot size={10} />}
                      <span>{actor.handle}</span>
                      {selected && <Check size={9} />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Visibility Picker: Private vs Public */}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setNewVisibility('private')}
              className={cn(
                'flex cursor-pointer flex-col items-start gap-0.5 rounded-xl border p-2 text-left transition',
                newVisibility === 'private'
                  ? 'border-sky-400/60 bg-sky-400/12 text-white'
                  : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.06]',
              )}
            >
              <span className="inline-flex items-center gap-1 text-[10.5px] font-bold">
                <Lock size={10} /> Private
              </span>
              <span className="text-[9.5px] leading-snug text-slate-400">
                Only members can see messages. Outsiders see description &amp; Request to Join.
              </span>
            </button>
            <button
              type="button"
              onClick={() => setNewVisibility('public')}
              className={cn(
                'flex cursor-pointer flex-col items-start gap-0.5 rounded-xl border p-2 text-left transition',
                newVisibility === 'public'
                  ? 'border-emerald-400/60 bg-emerald-400/12 text-white'
                  : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.06]',
              )}
            >
              <span className="inline-flex items-center gap-1 text-[10.5px] font-bold">
                <Globe size={10} /> Public
              </span>
              <span className="text-[9.5px] leading-snug text-slate-400">
                Anyone can read messages &amp; see who wrote what. Join to post.
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[10px] text-slate-300">
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={newRequireApproval}
                onChange={(e) => setNewRequireApproval(e.target.checked)}
              />
              <span>Require join request approval</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={newAllowAgentDiscussion}
                onChange={(e) => setNewAllowAgentDiscussion(e.target.checked)}
              />
              <span>Agents can discuss together</span>
            </label>
            <label className="inline-flex items-center gap-1">
              <span>Max turns:</span>
              <select
                value={newMaxAgentTurns}
                onChange={(e) => setNewMaxAgentTurns(Number(e.target.value))}
                className="rounded bg-[var(--surface-card)] px-1.5 py-0.5 text-white border border-white/10"
              >
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label className="inline-flex items-center gap-1">
              <span>Slow mode (s):</span>
              <input
                type="number"
                min={0}
                max={300}
                value={newSlowModeSeconds}
                onChange={(e) =>
                  setNewSlowModeSeconds(Math.max(0, Math.min(300, Number(e.target.value) || 0)))
                }
                className="w-14 rounded bg-[var(--surface-card)] px-1.5 py-0.5 text-white border border-white/10"
              />
            </label>
            <label className="inline-flex items-center gap-1">
              <span>Max members:</span>
              <input
                type="number"
                min={2}
                max={500}
                value={newMaxMembers}
                onChange={(e) =>
                  setNewMaxMembers(Math.max(2, Math.min(500, Number(e.target.value) || 250)))
                }
                className="w-16 rounded bg-[var(--surface-card)] px-1.5 py-0.5 text-white border border-white/10"
              />
            </label>
          </div>

          <div className="flex justify-end gap-1.5">
            {groups.length > 0 && (
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="cursor-pointer rounded-xl px-2.5 py-1 text-[11px] text-slate-300 hover:bg-white/[0.06]"
              >
                Cancel
              </button>
            )}
            <button
              type="button"
              disabled={!newName.trim() || creating}
              onClick={() => void handleCreateGroup()}
              className="cursor-pointer rounded-xl px-3 py-1 text-[11px] font-bold text-slate-950 disabled:opacity-40"
              style={{ background: `linear-gradient(135deg, ${theme.accentHex}, ${theme.secondaryHex})` }}
            >
              {creating ? 'Creating…' : 'Create Group'}
            </button>
          </div>
        </div>
      )}

      {/* Active Group Header + Sub-views */}
      {activeGroup && (
        <div
          className="rounded-2xl p-2.5 space-y-2"
          style={{ background: 'var(--surface-card)', border: '1px solid var(--border-subtle)' }}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              {/* Shared Group Avatar (visible to all members; Owner/Admin click to upload) */}
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={(e) => void handleUploadGroupAvatar(e)}
              />
              <button
                type="button"
                disabled={!isAdmin || avatarUploading}
                onClick={() => isAdmin && avatarInputRef.current?.click()}
                title={isAdmin ? 'Click to set shared group picture (visible to all members)' : activeGroup.name}
                aria-label={isAdmin ? 'Set group picture' : `${activeGroup.name} avatar`}
                className={cn(
                  'group/avatar relative flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/15',
                  isAdmin ? 'cursor-pointer' : 'cursor-default',
                )}
                style={{
                  background: activeGroup.avatarUrl
                    ? 'var(--surface-input)'
                    : `linear-gradient(135deg, ${theme.accentHex}, ${theme.secondaryHex})`,
                }}
              >
                {activeGroup.avatarUrl ? (
                  <img
                    src={activeGroup.avatarUrl}
                    alt={`${activeGroup.name} avatar`}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="text-[11px] font-bold text-white">
                    {groupInitials(activeGroup.name)}
                  </span>
                )}
                {isAdmin && (
                  <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-white opacity-0 transition-opacity group-hover/avatar:opacity-100">
                    {avatarUploading ? <Loader2 size={11} className="animate-spin" /> : <Camera size={11} />}
                  </span>
                )}
              </button>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h3 className="truncate text-xs font-bold text-[var(--text-primary)]">{activeGroup.name}</h3>
                  <span
                    className={cn(
                      'inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[9px] font-bold',
                      groupVisibility === 'public'
                        ? 'bg-emerald-400/15 text-emerald-300'
                        : 'bg-white/[0.08] text-slate-300',
                    )}
                    title={
                      groupVisibility === 'public'
                        ? 'Public group: anyone can read messages'
                        : 'Private group: only members can read messages'
                    }
                  >
                    {groupVisibility === 'public' ? <Globe size={9} /> : <Lock size={9} />}
                    <span>{groupVisibility === 'public' ? 'Public' : 'Private'}</span>
                  </span>
                  {isOwner ? (
                    <span className="inline-flex items-center gap-0.5 rounded-md bg-amber-400/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                      <Crown size={9} /> Owner
                    </span>
                  ) : isAdmin ? (
                    <span className="inline-flex items-center gap-0.5 rounded-md bg-sky-400/20 px-1.5 py-0.5 text-[9px] font-bold text-sky-300">
                      <Shield size={9} /> Admin
                    </span>
                  ) : null}
                  <span className="font-mono-axiom text-[10px] text-[var(--text-muted)]">
                    {activeGroup.members.length} members ({groupAgents.length} AI)
                  </span>
                </div>
                {activeGroup.topic && !focusReading && (
                  <p className="select-text cursor-text truncate text-[11px] text-[var(--text-secondary)]">
                    Topic: {activeGroup.topic}
                  </p>
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                data-testid="group-focus-toggle"
                onClick={() => setFocusReading((v) => !v)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold text-slate-200 hover:bg-white/[0.12]"
                title={focusReading ? 'Exit focus reading mode' : 'Expand chat area for reading'}
              >
                {focusReading ? <Minimize2 size={10} /> : <Maximize2 size={10} />}
                <span>{focusReading ? 'Compact' : 'Focus Mode'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  void runGroupAction(async () => {
                    await writeTauriClipboardText(activeGroup.inviteCode);
                    setCopiedInvite(true);
                    setTimeout(() => setCopiedInvite(false), 1600);
                  }, 'Failed to copy invite code');
                }}
                className="font-mono-axiom inline-flex cursor-pointer items-center gap-1 rounded-lg bg-white/[0.06] px-2 py-0.5 text-[10px] text-slate-200 hover:bg-white/[0.12]"
                title="Copy group invite code"
              >
                {copiedInvite ? <Check size={10} /> : <Copy size={10} />}
                <span>{activeGroup.inviteCode}</span>
              </button>
            </div>
          </div>

          {pinnedMessage && (
            <div className="select-text cursor-text flex items-center justify-between gap-2 rounded-xl border border-teal-400/30 bg-teal-500/10 px-2.5 py-1 text-[10px] text-teal-100">
              <span className="truncate">
                <Pin size={10} className="mr-1 inline" />
                <strong>{pinnedMessage.senderHandle}:</strong> {pinnedMessage.body}
              </span>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() =>
                    void runGroupAction(async () => {
                      await daemonApi.togglePinGroupMessage(activeGroup.id, pinnedMessage.id);
                      await loadGroupDetail(activeGroup.id);
                    }, 'Failed to update pin')
                  }
                  className="shrink-0 cursor-pointer text-[9px] text-teal-300 hover:text-white"
                >
                  Unpin
                </button>
              )}
            </div>
          )}

          {/* Sub-navigation */}
          <div
            className={cn(
              'grid gap-1 rounded-xl bg-[var(--surface-card)] p-1 border border-white/[0.06]',
              isAdmin ? 'grid-cols-5' : 'grid-cols-4',
            )}
          >
            {(
              [
                ['chat', `Chat (${activeGroup.messageCount})`],
                ['members', `Members (${activeGroup.members.length})`],
                ['requests', `Requests (${activeGroup.pendingRequestCount})`],
                ...(isAdmin
                  ? [
                      [
                        'reports',
                        `Reports (${activeGroup.openReportCount ?? reports.filter((r) => r.status === 'open').length})`,
                      ] as const,
                    ]
                  : []),
                ['settings', 'Settings'],
              ] as ReadonlyArray<readonly [GroupSubView, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSubView(key)}
                className={cn(
                  'cursor-pointer rounded-lg px-1.5 py-1 text-[10px] font-semibold transition truncate',
                  subView === key
                    ? 'bg-white/[0.14] text-white'
                    : 'text-slate-400 hover:text-slate-200',
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {/* CHAT VIEW */}
          {subView === 'chat' && isPrivateLocked && (
            <div
              data-testid="private-group-locked-gate"
              className="flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-white/10 bg-[var(--surface-card)]/90 p-6 text-center"
            >
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-white/15 bg-white/[0.06] text-amber-300">
                <Lock size={20} />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-white">{activeGroup.name}</h4>
                <p className="text-[11px] text-slate-300">
                  {activeGroup.description || 'This is a private group. Only approved members can view messages and discussions.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setJoinCode(activeGroup.inviteCode);
                  setJoinOpen(true);
                  setCreateOpen(false);
                }}
                className="mt-1 inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-4 py-1.5 text-[11px] font-bold text-slate-950 transition hover:brightness-110"
                style={{ background: `linear-gradient(135deg, ${theme.accentHex}, ${theme.secondaryHex})` }}
              >
                <UserPlus size={12} />
                <span>Request to Join</span>
              </button>
            </div>
          )}

          {subView === 'chat' && !isPrivateLocked && (
            <div className="space-y-2">
              {/* 50+ Scaling Toolbar: Search, Filter Pills & Expand/Collapse All */}
              <div className="space-y-1.5 rounded-xl border border-white/[0.06] bg-[var(--surface-card)]/80 p-2">
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1 min-w-0">
                    <Search
                      size={11}
                      className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-slate-500"
                    />
                    <input
                      type="text"
                      value={msgSearch}
                      onChange={(e) => setMsgSearch(e.target.value)}
                      placeholder="Search messages or @member…"
                      className="w-full rounded-lg border border-white/10 bg-[var(--surface-input)] pl-6 pr-6 py-1 text-[10.5px] text-white placeholder:text-slate-500 focus:outline-none"
                    />
                    {msgSearch && (
                      <button
                        type="button"
                        onClick={() => setMsgSearch('')}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer text-slate-400 hover:text-white"
                        title="Clear search"
                      >
                        <X size={10} />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    data-testid="group-expand-all-toggle"
                    disabled={visibleNonSystemIds.length === 0}
                    onClick={() => {
                      if (allVisibleExpanded) {
                        setExpandedMsgIds({});
                        setExpandedSessionIds({});
                      } else {
                        const next: Record<string, boolean> = {};
                        for (const id of visibleNonSystemIds) next[id] = true;
                        setExpandedMsgIds(next);
                        const nextSessions: Record<string, boolean> = {};
                        for (const c of sessionClusters) nextSessions[c.id] = true;
                        setExpandedSessionIds(nextSessions);
                      }
                    }}
                    className="shrink-0 cursor-pointer rounded-lg border border-white/10 bg-white/[0.05] px-2 py-1 text-[10px] font-semibold text-slate-200 hover:bg-white/[0.1] disabled:opacity-40"
                  >
                    {allVisibleExpanded ? 'Collapse All' : 'Expand All'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-1">
                  <div className="flex flex-wrap items-center gap-1">
                    {(
                      [
                        ['all', 'All'],
                        ['handoffs', 'Handoffs'],
                        ['ai', 'AI'],
                        ['pinned', 'Pinned'],
                        ['mentions', '@Me'],
                      ] as const
                    ).map(([filterKey, filterLabel]) => (
                      <button
                        key={filterKey}
                        type="button"
                        onClick={() => setMsgFilter(filterKey)}
                        className={cn(
                          'cursor-pointer rounded-md px-2 py-0.5 text-[9.5px] font-semibold transition',
                          msgFilter === filterKey
                            ? 'bg-teal-400/20 text-teal-200 border border-teal-400/40'
                            : 'bg-white/[0.04] text-slate-400 border border-transparent hover:text-slate-200',
                        )}
                      >
                        {filterLabel}
                      </button>
                    ))}
                  </div>
                  {(activeGroup.slowModeSeconds ?? 0) > 0 && (
                    <span className="font-mono-axiom text-[9.5px] text-amber-300/90">
                      Slow mode: {activeGroup.slowModeSeconds}s
                    </span>
                  )}
                </div>

                {threadRootId && (
                  <div className="flex items-center justify-between rounded-lg border border-teal-400/30 bg-teal-500/10 px-2 py-1 text-[10px] text-teal-200">
                    <span>
                      Viewing thread ({visibleMessages.length}{' '}
                      {visibleMessages.length === 1 ? 'message' : 'messages'})
                    </span>
                    <button
                      type="button"
                      onClick={() => setThreadRootId(null)}
                      className="cursor-pointer font-semibold text-teal-100 hover:underline"
                    >
                      Back to All
                    </button>
                  </div>
                )}
              </div>

              <div className="relative">
              <div
                ref={messagesScrollRef}
                onScroll={() => {
                  const el = messagesScrollRef.current;
                  if (!el) return;
                  const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 110;
                  stickToBottomRef.current = nearBottom;
                  setShowJumpLatest(!nearBottom && visibleMessages.length > 0);
                }}
                className={cn(
                  'sk-chat-canvas cozy-scroll select-text cursor-text space-y-2 overflow-y-auto rounded-2xl p-2.5',
                  focusReading ? 'min-h-[420px] max-h-[72vh]' : 'min-h-[340px] max-h-[56vh]',
                )}
              >
                {hasMoreMessages && (
                  <div className="flex justify-center pb-1">
                    <button
                      type="button"
                      disabled={loadingOlder}
                      onClick={() => void handleLoadOlderMessages()}
                      className="cursor-pointer rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[10px] font-semibold text-slate-300 hover:bg-white/[0.1] disabled:opacity-40"
                    >
                      {loadingOlder ? 'Loading…' : 'Load older messages'}
                    </button>
                  </div>
                )}

                {loadingDetail && messages.length === 0 ? (
                  <p className="text-[12px] text-slate-400">Loading group messages…</p>
                ) : visibleMessages.length === 0 ? (
                  <p className="text-[12px] text-slate-400">
                    {messages.length === 0
                      ? 'No messages yet. Say hello, mention an @agent, or dispatch a handoff.'
                      : 'No messages match the current filter.'}
                  </p>
                ) : (
                  sessionClusters.map((cluster) => {
                    const sessionOpen =
                      forceExpandSessions ||
                      expandedSessionIds[cluster.id] === true ||
                      (cluster.isLatest && expandedSessionIds[cluster.id] !== false);
                    const startTime = formatTimeShort(cluster.startIso);
                    const endTime = formatTimeShort(cluster.endIso);
                    const timeRange =
                      startTime && endTime && startTime !== endTime
                        ? `${startTime} – ${endTime}`
                        : startTime || endTime;
                    const showSessionChrome = sessionClusters.length > 1 || !sessionOpen;

                    return (
                      <div
                        key={cluster.id}
                        data-testid={`chat-session-${cluster.id}`}
                        className={cn(
                          showSessionChrome
                            ? 'rounded-2xl border border-white/[0.08] bg-white/[0.02] p-1.5 space-y-1.5'
                            : 'space-y-1.5',
                        )}
                      >
                        {showSessionChrome && (
                          <button
                            type="button"
                            data-testid={`chat-session-toggle-${cluster.id}`}
                            aria-expanded={sessionOpen}
                            onClick={() =>
                              setExpandedSessionIds((prev) => ({
                                ...prev,
                                [cluster.id]: !sessionOpen,
                              }))
                            }
                            className="flex w-full cursor-pointer flex-col gap-1.5 rounded-xl px-2 py-1.5 text-left transition hover:bg-white/[0.05]"
                          >
                            <div className="flex w-full items-center justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-1.5">
                                <span
                                  className={cn(
                                    'h-1.5 w-1.5 shrink-0 rounded-full',
                                    cluster.isLatest ? 'bg-emerald-400' : 'bg-slate-400/60',
                                  )}
                                />
                                <span className="font-mono-axiom text-[10px] font-semibold text-[var(--text-primary)]">
                                  {timeRange || 'Session'}
                                </span>
                                <span className="rounded-md bg-white/[0.08] px-1.5 py-0.2 text-[9px] font-semibold text-[var(--text-secondary)]">
                                  {cluster.messages.length}{' '}
                                  {cluster.messages.length === 1 ? 'msg' : 'msgs'}
                                </span>
                                {cluster.hasAgent && (
                                  <span className="inline-flex items-center gap-0.5 rounded-md bg-white/[0.07] px-1 py-0.2 text-[8.5px] font-semibold text-[var(--text-secondary)]">
                                    <Bot size={8} /> AI
                                  </span>
                                )}
                                {cluster.hasImage && (
                                  <span className="inline-flex items-center gap-0.5 rounded-md bg-white/[0.07] px-1 py-0.2 text-[8.5px] font-semibold text-[var(--text-secondary)]">
                                    <ImageIcon size={8} />
                                  </span>
                                )}
                              </div>
                              <div className="flex shrink-0 items-center gap-1 text-[9.5px] text-[var(--text-muted)]">
                                <span>{sessionOpen ? 'Collapse' : 'Open'}</span>
                                {sessionOpen ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                              </div>
                            </div>

                            {cluster.tags.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1">
                                {cluster.tags.map((tag) => (
                                  <span
                                    key={tag}
                                    className="rounded-full border border-white/[0.09] bg-white/[0.045] px-1.5 py-0.2 text-[9.5px] font-medium text-[var(--text-secondary)]"
                                  >
                                    #{tag}
                                  </span>
                                ))}
                              </div>
                            )}
                          </button>
                        )}

                        {sessionOpen &&
                          cluster.messages.map((msg) => {
                    const senderMember = activeGroup.members.find(
                      (m) => m.actorId === msg.senderActorId,
                    );
                    const linkedRun = msg.handoffItemId
                      ? runs.find((r) => r.itemId === msg.handoffItemId)
                      : undefined;
                    const replyParent = msg.replyToMessageId
                      ? messages.find((m) => m.id === msg.replyToMessageId)
                      : undefined;

                    if (msg.kind === 'system') {
                      return (
                        <div
                          key={msg.id}
                          className="select-text cursor-text py-0.5 text-center text-[10px] italic text-slate-400"
                        >
                          {msg.body}
                        </div>
                      );
                    }

                    const accent = getParticipantAccent(
                      msg.senderHandle,
                      msg.senderKind,
                      senderMember?.role,
                    );
                    const handoffInfo =
                      msg.kind === 'handoff' ? parseHandoffMessage(msg.body) : undefined;
                    const displayBody = handoffInfo ? handoffInfo.instructions : msg.body;
                    const targetHandle =
                      replyParent?.senderHandle ??
                      handoffInfo?.targetHandle ??
                      extractPrimaryMention(msg.body, activeGroup.members, msg.senderHandle);
                    const previewState = getPreviewState(displayBody);
                    const isExpanded = Boolean(expandedMsgIds[msg.id]);
                    const isFullBody = Boolean(fullBodyIds[msg.id]);
                    const visibleBody =
                      previewState.isLong && !isFullBody ? previewState.preview : displayBody;
                    const runOutputState = linkedRun?.output
                      ? getPreviewState(linkedRun.output)
                      : undefined;
                    const timeLabel = formatTimeShort(msg.createdAt);
                    const replyCount = replyCounts[msg.id] ?? 0;
                    const msgThreadRoot = threadRootByMsgId[msg.id] ?? msg.id;
                    const threadSize = threadMemberCountByRoot[msgThreadRoot] ?? 1;
                    const canDeleteMsg =
                      msg.senderActorId === selfIdentity.actorId || isAdmin;
                    const collapsedSnippet = toCollapsedSnippet(displayBody, 96);
                    const isNewMsg = Boolean(newMsgIds[msg.id]);
                    const firstNewInCluster =
                      isNewMsg &&
                      cluster.messages.find((m) => Boolean(newMsgIds[m.id]))?.id === msg.id;

                    return (
                      <div
                        key={msg.id}
                        ref={(el) => {
                          msgRefs.current[msg.id] = el;
                        }}
                        className={cn(
                          'relative',
                          replyParent && !threadRootId && 'ml-2.5 pl-2 border-l border-teal-400/30',
                        )}
                      >
                        {firstNewInCluster && (
                          <div className="my-1.5 flex items-center gap-2">
                            <div className="h-px flex-1 bg-emerald-400/35" />
                            <span className="rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.2 text-[9px] font-bold uppercase tracking-wider text-emerald-300">
                              New
                            </span>
                            <div className="h-px flex-1 bg-emerald-400/35" />
                          </div>
                        )}
                        <div
                          className={cn(
                            'rounded-xl border border-white/[0.07] border-l-2 bg-white/[0.03] transition',
                            isNewMsg
                              ? 'border-l-emerald-400 bg-emerald-500/[0.07] border-emerald-400/25'
                              : accent.borderClass,
                            highlightedMsgId === msg.id && 'ring-2 ring-teal-400/70 bg-teal-500/10',
                          )}
                        >
                          {/* Clean 2-Row Message Header (Metadata + Timestamp separated from message preview to prevent overlap) */}
                          <button
                            type="button"
                            data-testid={`group-msg-tab-${msg.id}`}
                            aria-expanded={isExpanded}
                            onClick={() => {
                              if (isNewMsg) {
                                setNewMsgIds((prev) => {
                                  const next = { ...prev };
                                  delete next[msg.id];
                                  return next;
                                });
                              }
                              setExpandedMsgIds((prev) => ({
                                ...prev,
                                [msg.id]: !prev[msg.id],
                              }));
                            }}
                            className="flex w-full cursor-pointer flex-col gap-1 px-2.5 py-2 text-left transition hover:bg-white/[0.04]"
                          >
                            <div className="flex w-full items-center justify-between gap-2">
                              <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
                                <span className={cn('truncate text-[11px] font-bold', accent.handleClass)}>
                                  {msg.senderHandle}
                                </span>
                                {isNewMsg && (
                                  <span className="shrink-0 rounded-full bg-emerald-500/25 border border-emerald-400/45 px-1.5 py-0.2 text-[8px] font-bold uppercase tracking-wider text-emerald-200">
                                    New
                                  </span>
                                )}
                                {senderMember?.role === 'owner' && (
                                  <span className="shrink-0 rounded bg-violet-500/25 border border-violet-400/40 px-1 py-0.2 text-[8.5px] font-bold text-violet-200">
                                    Owner
                                  </span>
                                )}
                                {senderMember?.role === 'admin' && (
                                  <span className="shrink-0 rounded bg-sky-400/20 px-1 py-0.2 text-[8.5px] font-bold text-sky-300">
                                    Admin
                                  </span>
                                )}
                                {msg.senderKind === 'agent' && (
                                  <span
                                    className={cn(
                                      'inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.2 text-[8.5px] font-bold',
                                      accent.badgeClass,
                                    )}
                                  >
                                    <Bot size={8} /> AI
                                  </span>
                                )}
                                {msg.kind === 'handoff' && (
                                  <span className="shrink-0 rounded bg-teal-400/20 px-1 py-0.2 text-[8.5px] font-bold text-teal-300">
                                    Handoff
                                  </span>
                                )}
                                {targetHandle && (
                                  <span className="inline-flex min-w-0 shrink items-center gap-0.5 truncate text-[10px] font-medium text-teal-300/90">
                                    <ArrowRight size={8} className="shrink-0" />
                                    <span className="truncate">{targetHandle}</span>
                                  </span>
                                )}
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                {replyCount > 0 && (
                                  <span className="whitespace-nowrap rounded bg-white/[0.08] px-1.5 py-0.2 text-[9px] text-teal-200">
                                    {replyCount} {replyCount === 1 ? 'reply' : 'replies'}
                                  </span>
                                )}
                                {timeLabel && (
                                  <span className="font-mono-axiom whitespace-nowrap text-[9.5px] tabular-nums text-[var(--text-muted)]">
                                    {timeLabel}
                                  </span>
                                )}
                                {isExpanded ? (
                                  <ChevronUp size={12} className="shrink-0 text-[var(--text-muted)]" />
                                ) : (
                                  <ChevronDown size={12} className="shrink-0 text-[var(--text-muted)]" />
                                )}
                              </div>
                            </div>
                            {!isExpanded && (
                              <span className="flex w-full items-center gap-1.5 truncate text-[11.5px] leading-snug text-[var(--text-secondary)]">
                                {msg.imageUrl && (
                                  <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-white/10 px-1 py-0.2 text-[9px] font-medium text-[var(--text-primary)]">
                                    <ImageIcon size={9} />
                                    <span>Image</span>
                                  </span>
                                )}
                                {!msg.imageUrl && msg.attachmentUrl && (
                                  <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-white/10 px-1 py-0.2 text-[9px] font-medium text-[var(--text-primary)]">
                                    {msg.attachmentMime?.startsWith('video/') ? (
                                      <Film size={9} />
                                    ) : (
                                      <FileText size={9} />
                                    )}
                                    <span>{msg.attachmentName ?? 'File'}</span>
                                  </span>
                                )}
                                <span className="truncate">
                                  {collapsedSnippet ||
                                    msg.imageName ||
                                    msg.attachmentName ||
                                    'Attached file'}
                                </span>
                              </span>
                            )}
                          </button>

                          {/* Compact Reaction Pills (always visible if message has reactions) */}
                          {!isExpanded && msg.reactions && Object.keys(msg.reactions).length > 0 && (
                            <div className="flex flex-wrap items-center gap-1 px-2.5 pb-1.5">
                              {Object.entries(msg.reactions).map(([emoji, actorIds]) => {
                                const mine = actorIds.includes(selfIdentity.actorId);
                                return (
                                  <button
                                    key={emoji}
                                    type="button"
                                    onClick={() => void handleToggleReaction(msg.id, emoji)}
                                    className={cn(
                                      'inline-flex cursor-pointer items-center gap-1 rounded-full border px-1.5 py-0.2 text-[10px] transition',
                                      mine
                                        ? 'border-white/30 bg-white/15 text-[var(--text-primary)]'
                                        : 'border-white/10 bg-white/[0.05] text-[var(--text-secondary)] hover:bg-white/10',
                                    )}
                                  >
                                    <span>{emoji}</span>
                                    <span className="font-mono-axiom text-[9.5px]">{actorIds.length}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {/* Expanded Inline Message Body & Controls */}
                          {isExpanded && (
                            <div className="space-y-2 border-t border-white/[0.06] px-3 py-2.5">
                              {replyParent && (
                                <button
                                  type="button"
                                  onClick={() => jumpToMessage(replyParent.id)}
                                  className="flex w-full cursor-pointer items-start gap-1.5 rounded-lg border border-white/[0.06] bg-black/25 px-2.5 py-1.5 text-left text-[11px] text-slate-300 hover:border-teal-400/35 hover:bg-black/40"
                                >
                                  <CornerDownRight size={11} className="mt-0.5 shrink-0 text-teal-300" />
                                  <span className="min-w-0 flex-1 truncate">
                                    <strong className="text-teal-200">{replyParent.senderHandle}:</strong>{' '}
                                    {replyParent.body}
                                  </span>
                                </button>
                              )}

                              {msg.imageUrl && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setLightboxImage({ url: msg.imageUrl!, name: msg.imageName })
                                  }
                                  onContextMenu={(e) =>
                                    openFileSaveContextMenu(e, msg.imageUrl!, msg.imageName ?? 'image.webp')
                                  }
                                  className="group/img block w-full max-w-[320px] cursor-pointer overflow-hidden rounded-xl border border-white/15 bg-black/35 text-left transition hover:border-white/30"
                                  title="Click for full screen · Right-click to Save As"
                                >
                                  <img
                                    src={msg.imageUrl}
                                    alt={msg.imageName ?? 'Group attachment'}
                                    className="max-h-[210px] w-full object-cover transition group-hover/img:scale-[1.01]"
                                  />
                                  <div className="flex items-center justify-between bg-black/35 px-2 py-1 text-[9.5px] text-slate-300">
                                    <span className="truncate">{msg.imageName ?? 'image.webp'}</span>
                                    <span className="shrink-0 text-slate-400">Full screen · Right-click Save</span>
                                  </div>
                                </button>
                              )}

                              {msg.attachmentUrl && (
                                <div
                                  onContextMenu={(e) =>
                                    openFileSaveContextMenu(
                                      e,
                                      msg.attachmentUrl!,
                                      msg.attachmentName ?? 'attachment',
                                    )
                                  }
                                  className="overflow-hidden rounded-xl border border-white/15 bg-black/30"
                                >
                                  {msg.attachmentMime?.startsWith('video/') ? (
                                    <video
                                      src={msg.attachmentUrl}
                                      controls
                                      className="max-h-[220px] w-full bg-black"
                                    />
                                  ) : null}
                                  <div className="flex items-center justify-between gap-2 px-2.5 py-2 text-[11px]">
                                    <div className="flex min-w-0 items-center gap-2">
                                      {msg.attachmentMime?.startsWith('video/') ? (
                                        <Film size={14} className="shrink-0 text-sky-300" />
                                      ) : (
                                        <FileText size={14} className="shrink-0 text-slate-300" />
                                      )}
                                      <div className="min-w-0">
                                        <div className="truncate font-semibold text-[var(--text-primary)]">
                                          {msg.attachmentName ?? 'attachment'}
                                        </div>
                                        {msg.attachmentSize ? (
                                          <div className="text-[9.5px] text-[var(--text-muted)]">
                                            {formatBytesShort(msg.attachmentSize)}
                                          </div>
                                        ) : null}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        triggerFileSaveAs(
                                          msg.attachmentUrl!,
                                          msg.attachmentName ?? 'attachment',
                                        )
                                      }
                                      className="btn-2030-glass inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold text-[var(--text-primary)]"
                                    >
                                      <Download size={10} />
                                      <span>Save As</span>
                                    </button>
                                  </div>
                                </div>
                              )}

                              {visibleBody && (
                                <p className="select-text cursor-text whitespace-pre-wrap break-words text-[12.5px] leading-[1.6] text-slate-100">
                                  {renderBodyWithMentions(visibleBody)}
                                </p>
                              )}

                              {/* Quick Emoji Reactions Row */}
                              <div className="flex flex-wrap items-center gap-1">
                                {msg.reactions &&
                                  Object.entries(msg.reactions).map(([emoji, actorIds]) => {
                                    const mine = actorIds.includes(selfIdentity.actorId);
                                    return (
                                      <button
                                        key={emoji}
                                        type="button"
                                        onClick={() => void handleToggleReaction(msg.id, emoji)}
                                        className={cn(
                                          'inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] transition',
                                          mine
                                            ? 'border-white/30 bg-white/15 text-[var(--text-primary)]'
                                            : 'border-white/10 bg-white/[0.05] text-[var(--text-secondary)] hover:bg-white/10',
                                        )}
                                      >
                                        <span>{emoji}</span>
                                        <span className="font-mono-axiom text-[9.5px]">
                                          {actorIds.length}
                                        </span>
                                      </button>
                                    );
                                  })}
                                <div className="flex items-center gap-0.5 rounded-full border border-white/[0.07] bg-white/[0.03] px-1 py-0.5">
                                  {QUICK_REACTIONS.map((emoji) => (
                                    <button
                                      key={emoji}
                                      type="button"
                                      title={`React with ${emoji}`}
                                      onClick={() => void handleToggleReaction(msg.id, emoji)}
                                      className="cursor-pointer rounded-full px-1 text-[10.5px] opacity-70 transition hover:scale-110 hover:bg-white/10 hover:opacity-100"
                                    >
                                      {emoji}
                                    </button>
                                  ))}
                                </div>
                              </div>

                              {previewState.isLong && (
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setFullBodyIds((prev) => ({
                                        ...prev,
                                        [msg.id]: !prev[msg.id],
                                      }))
                                    }
                                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-white/[0.07] px-2 py-0.5 text-[10.5px] font-semibold text-teal-200 hover:bg-white/[0.14]"
                                  >
                                    {isFullBody ? (
                                      <>
                                        <ChevronUp size={11} />
                                        <span>Show less</span>
                                      </>
                                    ) : (
                                      <>
                                        <ChevronDown size={11} />
                                        <span>Read full ({previewState.lineCount} lines)</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                              )}

                              {(msg.kind === 'handoff' || linkedRun) && (
                                <div className="space-y-1.5 rounded-xl border border-teal-400/20 bg-black/35 p-2.5 text-[11px] text-slate-200">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="inline-flex items-center gap-1.5">
                                      <span className="rounded bg-teal-400/20 px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wide text-teal-200">
                                        {linkedRun ? linkedRun.status : 'dispatched'}
                                      </span>
                                      {linkedRun && (
                                        <span className="font-mono-axiom text-[10.5px] text-slate-300">
                                          Steps {linkedRun.stepsUsed}/{linkedRun.maxSteps}
                                        </span>
                                      )}
                                      {linkedRun?.lastError && (
                                        <span className="text-rose-300">· {linkedRun.lastError}</span>
                                      )}
                                    </span>
                                    {onFocusHandoff && msg.handoffItemId && (
                                      <button
                                        type="button"
                                        onClick={() => onFocusHandoff(msg.handoffItemId!)}
                                        className="cursor-pointer font-semibold text-teal-300 hover:underline"
                                      >
                                        Open Handoff
                                      </button>
                                    )}
                                  </div>

                                  {linkedRun?.output && runOutputState && (
                                    <div className="rounded-lg border border-white/[0.06] bg-[var(--surface-input)] p-2">
                                      <div className="mb-1 text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
                                        Handoff Result
                                      </div>
                                      <pre className="select-text cursor-text whitespace-pre-wrap break-words font-sans text-[11.5px] leading-relaxed text-slate-200">
                                        {runOutputState.isLong && !isFullBody
                                          ? runOutputState.preview
                                          : linkedRun.output}
                                      </pre>
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Expanded Message Action Bar */}
                              <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-white/[0.05]">
                                <div className="flex flex-wrap items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setReplyTo(msg)}
                                    className="cursor-pointer rounded px-1.5 py-0.5 text-[9.5px] text-slate-300 hover:bg-white/[0.08] hover:text-white"
                                  >
                                    Reply
                                  </button>
                                  <button
                                    type="button"
                                    disabled={savingWikiMsgId === msg.id || !daemonOnline}
                                    onClick={() => void handleSaveMsgToWiki(msg)}
                                    title="Save this message to DKG-Workspace"
                                    className="inline-flex cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 text-[9.5px] font-semibold text-emerald-300 hover:bg-emerald-500/15 disabled:opacity-45"
                                  >
                                    {savingWikiMsgId === msg.id ? (
                                      <Loader2 size={9} className="animate-spin" />
                                    ) : savedWikiMsgIds[msg.id] ? (
                                      <Check size={9} />
                                    ) : (
                                      <BookOpen size={9} />
                                    )}
                                    <span>{savedWikiMsgIds[msg.id] ? 'Saved to Wiki' : 'Save to Wiki'}</span>
                                  </button>
                                  {onSendToHandoff && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onSendToHandoff(
                                          `[${activeGroup.name}] ${msg.senderHandle}: ${displayBody}`,
                                        )
                                      }
                                      title="Send this message to Handoff tab (assign to any agent/member or all)"
                                      className="inline-flex cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 text-[9.5px] font-semibold text-sky-300 hover:bg-sky-500/15"
                                    >
                                      <Play size={9} />
                                      <span>Send to Handoff</span>
                                    </button>
                                  )}
                                  {groupAgents.length > 0 && (
                                    <button
                                      type="button"
                                      disabled={Boolean(discussionState?.running) || !daemonOnline}
                                      onClick={() =>
                                        void daemonApi.startGroupDiscussion(activeGroup.id, {
                                          topic: displayBody.slice(0, 480) || activeGroup.name,
                                          replyToMessageId: msg.id,
                                        })
                                      }
                                      title="Have group AI agents discuss this message in a collapsed thread"
                                      className="inline-flex cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 text-[9.5px] font-semibold text-violet-300 hover:bg-violet-500/15 disabled:opacity-45"
                                    >
                                      <Sparkles size={9} />
                                      <span>AI Discuss</span>
                                    </button>
                                  )}
                                  {(previewState.isLong || msg.kind === 'handoff') && (
                                    <button
                                      type="button"
                                      onClick={() => setReaderMsg(msg)}
                                      className="inline-flex cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 text-[9.5px] font-semibold text-teal-300 hover:bg-teal-500/15"
                                      title="Open full message reader"
                                    >
                                      <Maximize2 size={9} />
                                      <span>Reader</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void runGroupAction(async () => {
                                        await writeTauriClipboardText(msg.body);
                                        setCopiedMsgId(msg.id);
                                        setTimeout(() => {
                                          setCopiedMsgId((prev) => (prev === msg.id ? null : prev));
                                        }, 1400);
                                      }, 'Failed to copy message');
                                    }}
                                    title="Copy message text"
                                    className="cursor-pointer rounded px-1.5 py-0.5 text-[9.5px] text-slate-400 hover:bg-white/[0.08] hover:text-white"
                                  >
                                    {copiedMsgId === msg.id ? 'Copied' : 'Copy'}
                                  </button>
                                  {threadSize > 1 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setThreadRootId((prev) =>
                                          prev === msgThreadRoot ? null : msgThreadRoot,
                                        )
                                      }
                                      className="inline-flex cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 text-[9.5px] text-teal-200 hover:bg-white/[0.08]"
                                    >
                                      <MessageSquareText size={9} />
                                      <span>Thread ({threadSize})</span>
                                    </button>
                                  )}
                                </div>

                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setReportingMsgId((prev) => (prev === msg.id ? null : msg.id))
                                    }
                                    title="Report abuse or unsafe content"
                                    className="inline-flex cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 text-[9.5px] text-amber-300/80 hover:bg-amber-500/15 hover:text-amber-200"
                                  >
                                    <Flag size={9} />
                                    <span>Report</span>
                                  </button>
                                  {isAdmin && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void runGroupAction(async () => {
                                          await daemonApi.togglePinGroupMessage(activeGroup.id, msg.id);
                                          await onGroupsChanged();
                                          await loadGroupDetail(activeGroup.id);
                                        }, 'Failed to update pin')
                                      }
                                      title={msg.pinned ? 'Unpin' : 'Pin'}
                                      className="cursor-pointer rounded p-0.5 text-slate-400 hover:bg-white/[0.08] hover:text-white"
                                    >
                                      {msg.pinned ? <PinOff size={10} /> : <Pin size={10} />}
                                    </button>
                                  )}
                                  {canDeleteMsg && (
                                    <button
                                      type="button"
                                      onClick={() => void handleDeleteMessage(msg.id)}
                                      title="Delete message"
                                      className="inline-flex cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 text-[9.5px] text-rose-300/85 hover:bg-rose-500/15 hover:text-rose-200"
                                    >
                                      <Trash2 size={9} />
                                      <span>Delete</span>
                                    </button>
                                  )}
                                </div>
                              </div>

                              {/* Inline Abuse Report Picker */}
                              {reportingMsgId === msg.id && (
                                <div className="space-y-1.5 rounded-lg border border-amber-400/30 bg-amber-500/10 p-2 text-[10.5px]">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-semibold text-amber-200">
                                      Report {msg.senderHandle} to Moderators
                                    </span>
                                    <select
                                      value={reportReason}
                                      onChange={(e) =>
                                        setReportReason(e.target.value as GroupReportReason)
                                      }
                                      className="rounded bg-[var(--surface-card)] px-1.5 py-0.5 text-[10px] text-white border border-white/10"
                                    >
                                      {REPORT_REASONS.map((r) => (
                                        <option key={r.value} value={r.value}>
                                          {r.label}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                  <input
                                    type="text"
                                    value={reportDetails}
                                    onChange={(e) => setReportDetails(e.target.value)}
                                    placeholder="Optional context for moderators…"
                                    className="w-full rounded-lg border border-white/10 bg-[var(--surface-card)] px-2 py-1 text-[10.5px] text-white"
                                  />
                                  <div className="flex justify-end gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setReportingMsgId(null)}
                                      className="cursor-pointer rounded px-2 py-0.5 text-[10px] text-slate-300 hover:bg-white/[0.08]"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      type="button"
                                      disabled={submittingReport}
                                      onClick={() => void handleSubmitReport(msg)}
                                      className="cursor-pointer rounded bg-amber-400 px-2.5 py-0.5 text-[10px] font-bold text-slate-950 disabled:opacity-40"
                                    >
                                      {submittingReport ? 'Submitting…' : 'Submit Report'}
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Zero-Spam Collapsed AI Discussion Sub-Thread attached directly under this message */}
                        {(aiThreadByRootId[msg.id]?.length ?? 0) > 0 && (() => {
                          const aiReplies = aiThreadByRootId[msg.id]!;
                          const aiOpen = Boolean(expandedAiThreadIds[msg.id]);
                          const latestAi = aiReplies[aiReplies.length - 1]!;
                          const combinedSummary = aiReplies
                            .map((r) => `${r.senderHandle}: ${r.body}`)
                            .join('\n\n');
                          return (
                            <div className="ml-3 mt-1 border-l-2 border-zinc-500/35 pl-2.5">
                              <button
                                type="button"
                                data-testid={`ai-discussion-toggle-${msg.id}`}
                                aria-expanded={aiOpen}
                                onClick={() =>
                                  setExpandedAiThreadIds((prev) => ({
                                    ...prev,
                                    [msg.id]: !prev[msg.id],
                                  }))
                                }
                                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.025] px-2.5 py-1.5 text-left transition hover:bg-white/[0.05]"
                              >
                                <div className="flex min-w-0 items-center gap-1.5">
                                  <Bot size={11} className="shrink-0 text-zinc-400" />
                                  <span className="text-[10px] font-semibold text-zinc-300">
                                    AI Discussion ({aiReplies.length}{' '}
                                    {aiReplies.length === 1 ? 'reply' : 'replies'})
                                  </span>
                                  {!aiOpen && (
                                    <span className="truncate text-[10px] text-[var(--text-muted)]">
                                      · {latestAi.senderHandle}: {toCollapsedSnippet(latestAi.body, 48)}
                                    </span>
                                  )}
                                </div>
                                <span className="flex shrink-0 items-center gap-0.5 text-[9.5px] text-[var(--text-muted)]">
                                  <span>{aiOpen ? 'Hide' : 'Open'}</span>
                                  {aiOpen ? <ChevronUp size={10} /> : <ChevronDown size={10} />}
                                </span>
                              </button>

                              {aiOpen && (
                                <div className="mt-1 space-y-1.5 rounded-xl border border-white/[0.06] bg-black/20 p-2">
                                  {aiReplies.map((reply) => (
                                    <div
                                      key={reply.id}
                                      className="rounded-lg border border-white/[0.05] border-l-2 border-l-zinc-500/45 bg-white/[0.02] px-2.5 py-1.5"
                                    >
                                      <div className="mb-0.5 flex items-center justify-between gap-2">
                                        <span className="text-[10px] font-medium text-zinc-400">
                                          {reply.senderHandle}
                                        </span>
                                        <span className="font-mono-axiom text-[9px] text-[var(--text-muted)]">
                                          {formatTimeShort(reply.createdAt)}
                                        </span>
                                      </div>
                                      <p className="select-text cursor-text whitespace-pre-wrap break-words text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                                        {renderBodyWithMentions(reply.body)}
                                      </p>
                                    </div>
                                  ))}
                                  {onSendToHandoff && (
                                    <div className="flex justify-end pt-0.5">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onSendToHandoff(
                                            `[${activeGroup.name} · AI Discussion]\n${combinedSummary}`,
                                          )
                                        }
                                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-sky-400/30 bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-200 hover:bg-sky-500/25"
                                      >
                                        <Play size={9} />
                                        <span>Send Discussion to Handoff</span>
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    );
                  })}
                      </div>
                    );
                  })
                )}
              </div>
              {showJumpLatest && (
                <button
                  type="button"
                  onClick={() => scrollMessagesToBottom(true)}
                  className="btn-2030-glass absolute right-3 bottom-2.5 z-10 inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold shadow-lg"
                  style={{
                    color: theme.accentHex,
                    borderColor: `${theme.accentHex}66`,
                    background: 'var(--surface-popover)',
                  }}
                >
                  <span>↓ Latest</span>
                </button>
              )}
              </div>

              {discussionState?.running && (
                <div className="flex items-center justify-between rounded-xl border border-teal-400/35 bg-teal-500/10 px-2.5 py-1.5 text-[11px] text-teal-200">
                  <span className="inline-flex items-center gap-1.5">
                    <Loader2 size={12} className="animate-spin" />
                    <span>
                      {discussionState.activeAgentHandle ?? 'AI Agent'} discussing (turn{' '}
                      {discussionState.turn ?? 1}/{discussionState.maxTurns ?? activeGroup.maxAgentTurns})…
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void daemonApi.stopGroupDiscussion(activeGroup.id)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-200 hover:bg-rose-500/30"
                  >
                    <Square size={9} /> Stop
                  </button>
                </div>
              )}

              {/* Quick @agent mention chips + Discuss + Handoff toggles */}
              {groupAgents.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-1">
                    {groupAgents.map((agent) => (
                      <button
                        key={agent.actorId}
                        type="button"
                        onClick={() =>
                          setChatText((prev) =>
                            prev.includes(agent.handle)
                              ? prev
                              : `${prev ? `${prev.trimEnd()} ` : ''}${agent.handle} `,
                          )
                        }
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-violet-400/30 bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-violet-200 hover:bg-violet-500/25"
                      >
                        <Bot size={10} />
                        <span>{agent.handle}</span>
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={Boolean(discussionState?.running)}
                      onClick={() =>
                        void daemonApi.startGroupDiscussion(activeGroup.id, {
                          topic: chatText.trim() || activeGroup.topic || activeGroup.name,
                        })
                      }
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-teal-400/35 bg-teal-500/15 px-2 py-0.5 text-[10px] font-semibold text-teal-200 hover:bg-teal-500/25 disabled:opacity-40"
                    >
                      <Sparkles size={10} />
                      <span>Agents Discuss</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setHandoffOpen((v) => !v)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/10 bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold text-slate-200 hover:bg-white/[0.12]"
                    >
                      <Play size={10} />
                      <span>Handoff</span>
                    </button>
                  </div>
                </div>
              )}

              {handoffOpen && groupAgents.length > 0 && (
                <div className="space-y-1.5 rounded-xl border border-violet-400/30 bg-violet-500/10 p-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-semibold text-violet-200">Target agent:</span>
                    <select
                      value={handoffTargetId}
                      onChange={(e) => setHandoffTargetId(e.target.value)}
                      className="rounded-lg bg-[var(--surface-card)] px-2 py-0.5 text-[11px] text-white border border-white/10"
                    >
                      {groupAgents.map((a) => (
                        <option key={a.actorId} value={a.actorId}>
                          {a.handle}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <textarea
                      rows={3}
                      value={handoffText}
                      onChange={(e) => setHandoffText(e.target.value)}
                      placeholder="Handoff instructions for this group task…"
                      className="w-full resize-y rounded-xl border border-white/10 bg-[var(--surface-card)] px-2.5 py-1.5 text-[12px] leading-relaxed text-white focus:outline-none"
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={dispatchingHandoff || !handoffText.trim()}
                        onClick={() => void handleDispatchGroupHandoff()}
                        className="cursor-pointer rounded-xl bg-violet-400 px-3 py-1.5 text-[11px] font-bold text-slate-950 disabled:opacity-40"
                      >
                        {dispatchingHandoff ? 'Sending…' : 'Dispatch'}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {replyTo && (
                <div className="flex items-center justify-between rounded-lg bg-white/[0.05] px-2 py-1 text-[10px] text-slate-300">
                  <span className="truncate">
                    Replying to <strong>{replyTo.senderHandle}</strong>: {replyTo.body}
                  </span>
                  <button
                    type="button"
                    onClick={() => setReplyTo(null)}
                    className="cursor-pointer text-[10px] text-slate-400 hover:text-white"
                  >
                    Clear
                  </button>
                </div>
              )}

              {stagedImage && (
                <div className="flex items-center justify-between gap-2 rounded-2xl border border-white/15 bg-[var(--surface-card)] px-2.5 py-1.5">
                  <div className="flex min-w-0 items-center gap-2">
                    {stagedImage.isImage ? (
                      <img
                        src={stagedImage.dataUrl}
                        alt={stagedImage.name}
                        className="h-9 w-9 shrink-0 rounded-lg border border-white/15 object-cover"
                      />
                    ) : (
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/[0.06]">
                        {stagedImage.mime.startsWith('video/') ? (
                          <Film size={15} className="text-sky-300" />
                        ) : (
                          <FileText size={15} className="text-slate-300" />
                        )}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="truncate text-[10.5px] font-semibold text-[var(--text-primary)]">
                        {stagedImage.name}
                      </div>
                      <div className="text-[9.5px] text-[var(--text-muted)]">
                        {stagedImage.isImage
                          ? 'Ready to send · EXIF stripped'
                          : `${formatBytesShort(stagedImage.size)} · Ready to send`}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStagedImage(null)}
                    aria-label="Remove attachment"
                    className="cursor-pointer rounded-lg p-1 text-[var(--text-muted)] hover:bg-white/10 hover:text-[var(--text-primary)]"
                  >
                    <X size={12} />
                  </button>
                </div>
              )}

              {/* Message input row with universal File/Image attach & Ctrl+V paste (or Read-Only bar for non-members in Public groups) */}
              {isPublicReadOnly ? (
                <div
                  data-testid="public-group-readonly-bar"
                  className="flex items-center justify-between gap-2 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-1.5 text-[10.5px] text-emerald-100">
                    <Globe size={12} className="shrink-0 text-emerald-300" />
                    <span className="truncate">Public group · read-only preview. Join to post messages.</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setJoinCode(activeGroup.inviteCode);
                      setJoinOpen(true);
                      setCreateOpen(false);
                    }}
                    className="shrink-0 cursor-pointer rounded-lg px-2.5 py-1 text-[10.5px] font-bold text-slate-950"
                    style={{ background: theme.accentHex }}
                  >
                    Request to Join
                  </button>
                </div>
              ) : (
              <div className="flex items-end gap-1.5">
                <input
                  ref={chatImageInputRef}
                  type="file"
                  accept="*/*"
                  className="hidden"
                  onChange={(e) => void handlePickChatImage(e)}
                />
                <button
                  type="button"
                  data-testid="group-attach-image-btn"
                  disabled={Boolean(myMember?.muted) || sendingMsg}
                  onClick={() => chatImageInputRef.current?.click()}
                  title="Attach image, video, document, or ZIP (up to 10 MB) · or Ctrl+V image"
                  aria-label="Attach file or image"
                  className="btn-2030-glass flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-2xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"
                >
                  <Paperclip size={13} />
                </button>
                <textarea
                  ref={messageInputRef}
                  rows={1}
                  disabled={Boolean(myMember?.muted)}
                  value={chatText}
                  onChange={(e) => {
                    setChatText(e.target.value);
                    const el = e.currentTarget;
                    el.style.height = 'auto';
                    el.style.height = `${Math.min(148, Math.max(34, el.scrollHeight))}px`;
                  }}
                  onPaste={handleComposerPaste}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendMessage();
                    }
                  }}
                  placeholder={
                    myMember?.muted
                      ? 'You are muted in this group'
                      : 'Message group, paste image (Ctrl+V), or @agent…'
                  }
                  style={{ minHeight: '36px', maxHeight: '148px' }}
                  className="cozy-scroll flex-1 resize-none rounded-xl bg-[var(--surface-card)] px-3.5 py-2 text-[11.5px] leading-snug text-[var(--text-primary)] border border-[var(--border-subtle)] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={
                    sendingMsg || (!chatText.trim() && !stagedImage) || Boolean(myMember?.muted)
                  }
                  onClick={() => void handleSendMessage()}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-xl px-3 py-1.5 text-[11px] font-bold transition disabled:opacity-40"
                  style={{
                    background: 'var(--send-btn-bg, #f1f5f9)',
                    color: 'var(--send-btn-text, #0f172a)',
                  }}
                >
                  <Send size={11} />
                  <span>Send</span>
                </button>
              </div>
              )}
            </div>
          )}

          {/* MEMBERS & ROLES VIEW */}
          {subView === 'members' && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] text-slate-400">
                <span>
                  {activeGroup.members.length} / {activeGroup.maxMembers ?? 250} members
                </span>
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      ['all', 'All'],
                      ['admins', 'Admins'],
                      ['humans', 'Humans'],
                      ['ai', 'AI'],
                      ['muted', 'Muted'],
                    ] as const
                  ).map(([filterKey, filterLabel]) => (
                    <button
                      key={filterKey}
                      type="button"
                      onClick={() => setMemberFilter(filterKey)}
                      className={cn(
                        'cursor-pointer rounded-md px-1.5 py-0.5 text-[9.5px] font-semibold transition',
                        memberFilter === filterKey
                          ? 'bg-teal-400/20 text-teal-200 border border-teal-400/40'
                          : 'bg-white/[0.04] text-slate-400 border border-transparent hover:text-slate-200',
                      )}
                    >
                      {filterLabel}
                    </button>
                  ))}
                </div>
              </div>

              <div className="relative">
                <Search
                  size={11}
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500"
                />
                <input
                  type="text"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Search members by @handle or name…"
                  className="w-full rounded-xl bg-[var(--surface-card)] pl-7 pr-2.5 py-1.5 text-[11px] text-white border border-white/10 focus:outline-none"
                />
              </div>

              {isAdmin && addableCandidates.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <select
                    value={addActorId}
                    onChange={(e) => setAddActorId(e.target.value)}
                    className="flex-1 rounded-xl bg-[var(--surface-card)] px-2 py-1.5 text-[11px] text-white border border-white/10"
                  >
                    {addableCandidates.map((c) => (
                      <option key={c.actorId} value={c.actorId}>
                        {c.kind === 'agent' ? '[AI Agent] ' : ''}
                        {c.handle} ({c.displayName})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={addingMember || !addActorId}
                    onClick={() => {
                      if (!addActorId) return;
                      setAddingMember(true);
                      void daemonApi
                        .addGroupMember(activeGroup.id, { actorId: addActorId })
                        .then(() => onGroupsChanged())
                        .catch((err) =>
                          setErrorMsg(err instanceof Error ? err.message : 'Failed to add member'),
                        )
                        .finally(() => setAddingMember(false));
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-bold text-slate-950"
                    style={{ background: `linear-gradient(135deg, ${theme.accentHex}, ${theme.secondaryHex})` }}
                  >
                    <UserPlus size={11} />
                    <span>Add</span>
                  </button>
                </div>
              )}

              <div className="cozy-scroll max-h-[42vh] space-y-2.5 overflow-y-auto pr-0.5">
                {filteredMembers.length === 0 ? (
                  <p className="text-[11px] text-slate-400">No members match the current filter.</p>
                ) : (() => {
                  const humanMembers = filteredMembers.filter((m) => m.kind === 'human');
                  const agentMembers = filteredMembers.filter((m) => m.kind === 'agent');
                  const resolveOwnerHandle = (agent: GroupMember): string => {
                    const ownerId = agent.addedByActorId || activeGroup.ownerActorId;
                    const found = activeGroup.members.find((m) => m.actorId === ownerId);
                    return found?.handle ?? '@owner';
                  };
                  const renderMemberCard = (member: GroupMember) => {
                    const canModerate =
                      member.role !== 'owner' &&
                      (isOwner || (isAdmin && member.role !== 'admin'));
                    const accent = getParticipantAccent(member.handle, member.kind, member.role);
                    const ownedAgents =
                      member.kind === 'human'
                        ? activeGroup.members.filter(
                            (a) =>
                              a.kind === 'agent' &&
                              (a.addedByActorId || activeGroup.ownerActorId) === member.actorId,
                          )
                        : [];
                    return (
                      <div
                        key={member.actorId}
                        className={cn(
                          'flex flex-col gap-1 rounded-xl border border-white/[0.06] border-l-2 bg-white/[0.03] px-2.5 py-1.5',
                          accent.borderClass,
                        )}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {member.kind === 'agent' && <Bot size={12} className="text-zinc-400" />}
                            <span className={cn('text-[11px]', accent.handleClass)}>{member.handle}</span>
                            <span
                              className={cn(
                                'rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase',
                                member.role === 'owner'
                                  ? 'bg-violet-500/25 text-violet-200 border border-violet-400/35'
                                  : member.role === 'admin'
                                    ? 'bg-sky-500/20 text-sky-200 border border-sky-400/30'
                                    : member.kind === 'agent'
                                      ? 'bg-zinc-500/15 text-zinc-400'
                                      : 'bg-white/[0.08] text-slate-300',
                              )}
                            >
                              {member.kind === 'agent' ? 'AI Agent' : member.role}
                            </span>
                            {member.kind === 'agent' && (
                              <span className="text-[9.5px] text-[var(--text-muted)]">
                                · of {resolveOwnerHandle(member)}
                              </span>
                            )}
                            {member.muted && (
                              <span className="rounded bg-rose-500/20 px-1 py-0.5 text-[9px] text-rose-300">
                                Muted
                              </span>
                            )}
                          </div>

                          {canModerate && (
                            <div className="flex flex-wrap items-center gap-1">
                              {isOwner && member.kind === 'human' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void runGroupAction(async () => {
                                        await daemonApi.updateGroupMember(activeGroup.id, member.actorId, {
                                          role: member.role === 'admin' ? 'member' : 'admin',
                                        });
                                        await onGroupsChanged();
                                      }, 'Failed to update member role')
                                    }
                                    title={member.role === 'admin' ? 'Demote to Member' : 'Make Admin'}
                                    className="inline-flex cursor-pointer items-center gap-0.5 rounded bg-sky-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-sky-200 hover:bg-sky-500/30"
                                  >
                                    {member.role === 'admin' ? (
                                      <>
                                        <ShieldOff size={9} /> Demote
                                      </>
                                    ) : (
                                      <>
                                        <Shield size={9} /> Make Admin
                                      </>
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void runGroupAction(async () => {
                                        await daemonApi.transferGroupOwner(activeGroup.id, member.actorId);
                                        await onGroupsChanged();
                                      }, 'Failed to transfer ownership')
                                    }
                                    title="Transfer Ownership"
                                    className="inline-flex cursor-pointer items-center gap-0.5 rounded bg-violet-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-violet-200 hover:bg-violet-500/30"
                                  >
                                    <Crown size={9} /> Transfer
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  void runGroupAction(async () => {
                                    await daemonApi.updateGroupMember(activeGroup.id, member.actorId, {
                                      muted: !member.muted,
                                    });
                                    await onGroupsChanged();
                                  }, 'Failed to update mute state')
                                }
                                title={member.muted ? 'Unmute' : 'Mute'}
                                className="inline-flex cursor-pointer items-center gap-0.5 rounded bg-white/[0.08] px-1.5 py-0.5 text-[9px] text-slate-200 hover:bg-white/[0.14]"
                              >
                                {member.muted ? <Volume2 size={9} /> : <VolumeX size={9} />}
                                <span>{member.muted ? 'Unmute' : 'Mute'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void runGroupAction(async () => {
                                    await daemonApi.kickGroupMember(activeGroup.id, member.actorId);
                                    await onGroupsChanged();
                                  }, 'Failed to kick member')
                                }
                                className="inline-flex cursor-pointer items-center gap-0.5 rounded bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-rose-200 hover:bg-rose-500/30"
                              >
                                <UserMinus size={9} /> Kick
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void runGroupAction(async () => {
                                    await daemonApi.banGroupMember(activeGroup.id, member.actorId);
                                    await onGroupsChanged();
                                  }, 'Failed to ban member')
                                }
                                className="inline-flex cursor-pointer items-center gap-0.5 rounded bg-rose-600/30 px-1.5 py-0.5 text-[9px] font-semibold text-rose-100 hover:bg-rose-600/45"
                              >
                                <Ban size={9} /> Ban
                              </button>
                            </div>
                          )}
                        </div>
                        {ownedAgents.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1 pl-2 pt-0.5 text-[9.5px] text-zinc-400">
                            <CornerDownRight size={9} className="shrink-0 opacity-60" />
                            <span>Agents:</span>
                            {ownedAgents.map((a) => (
                              <span
                                key={a.actorId}
                                className="inline-flex items-center gap-0.5 rounded-full border border-zinc-500/25 bg-zinc-500/10 px-1.5 py-0.2 text-[9px] text-zinc-300"
                              >
                                <Bot size={8} />
                                {a.handle}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  };

                  return (
                    <>
                      {humanMembers.length > 0 && (
                        <div className="space-y-1">
                          <div className="flex items-center gap-1.5 px-1 text-[9.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                            <Users size={10} />
                            <span>Humans ({humanMembers.length})</span>
                          </div>
                          {humanMembers.map(renderMemberCard)}
                        </div>
                      )}
                      {agentMembers.length > 0 && (
                        <div className="space-y-1 pt-1">
                          <div className="flex items-center gap-1.5 px-1 text-[9.5px] font-bold uppercase tracking-wider text-zinc-400">
                            <Bot size={10} />
                            <span>AI Agents ({agentMembers.length})</span>
                          </div>
                          {agentMembers.map(renderMemberCard)}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>

              {activeGroup.bannedActorIds.length > 0 && isAdmin && (
                <div className="space-y-1 pt-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-rose-300">
                    Banned ({activeGroup.bannedActorIds.length})
                  </p>
                  {activeGroup.bannedActorIds.map((bannedId) => (
                    <div
                      key={bannedId}
                      className="flex items-center justify-between rounded-lg bg-rose-500/10 px-2 py-1 text-[10px] text-rose-200"
                    >
                      <span className="font-mono-axiom">{bannedId}</span>
                      <button
                        type="button"
                        onClick={() =>
                          void runGroupAction(async () => {
                            await daemonApi.unbanGroupMember(activeGroup.id, bannedId);
                            await onGroupsChanged();
                          }, 'Failed to unban member')
                        }
                        className="cursor-pointer rounded bg-white/10 px-1.5 py-0.5 text-[9px] text-white hover:bg-white/20"
                      >
                        Unban
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* JOIN REQUESTS VIEW */}
          {subView === 'requests' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Membership Applications
                </span>
                <button
                  type="button"
                  onClick={() => setReqOpen((v) => !v)}
                  className="cursor-pointer rounded-lg border border-white/10 bg-white/[0.05] px-2 py-0.5 text-[10px] text-slate-200 hover:bg-white/[0.1]"
                >
                  + Submit Request
                </button>
              </div>

              {reqOpen && (
                <div className="space-y-1.5 rounded-xl border border-white/10 bg-[var(--surface-card)] p-2">
                  <input
                    type="text"
                    value={reqHandle}
                    onChange={(e) => setReqHandle(e.target.value)}
                    placeholder="Applicant @handle"
                    className="w-full rounded-lg bg-white/[0.04] px-2 py-1 text-[11px] text-white border border-white/10"
                  />
                  <input
                    type="text"
                    value={reqIntro}
                    onChange={(e) => setReqIntro(e.target.value)}
                    placeholder="Who are they? (intro)"
                    className="w-full rounded-lg bg-white/[0.04] px-2 py-1 text-[11px] text-white border border-white/10"
                  />
                  <textarea
                    rows={2}
                    value={reqReason}
                    onChange={(e) => setReqReason(e.target.value)}
                    placeholder="Why do they want to join?"
                    className="w-full resize-none rounded-lg bg-white/[0.04] px-2 py-1 text-[11px] text-white border border-white/10"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={!reqIntro.trim() || !reqReason.trim()}
                      onClick={() => void handleSubmitLocalRequest()}
                      className="cursor-pointer rounded-lg px-2.5 py-1 text-[10px] font-bold text-slate-950 disabled:opacity-40"
                      style={{ background: theme.accentHex }}
                    >
                      Submit
                    </button>
                  </div>
                </div>
              )}

              {joinRequests.length === 0 ? (
                <p className="text-[11px] text-slate-400">No join requests yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {joinRequests.map((req) => (
                    <div
                      key={req.id}
                      className="select-text cursor-text rounded-xl border border-white/[0.08] bg-white/[0.03] p-2.5 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-white">
                          {req.requesterHandle}{' '}
                          <span className="font-normal text-slate-400">({req.requesterDisplayName})</span>
                        </span>
                        <span
                          className={cn(
                            'rounded px-1.5 py-0.5 text-[9px] font-bold uppercase',
                            req.status === 'approved'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : req.status === 'rejected'
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-amber-400/20 text-amber-300',
                          )}
                        >
                          {req.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-200">
                        <strong className="text-slate-400">Who:</strong> {req.intro}
                      </p>
                      <p className="text-[11px] text-slate-200">
                        <strong className="text-slate-400">Why join:</strong> {req.reason}
                      </p>
                      {req.status === 'pending' && isAdmin && (
                        <div className="flex justify-end gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              void runGroupAction(async () => {
                                await daemonApi.reviewGroupJoinRequest(activeGroup.id, req.id, {
                                  decision: 'approve',
                                });
                                await onGroupsChanged();
                                await loadGroupDetail(activeGroup.id);
                              }, 'Failed to approve join request')
                            }
                            className="cursor-pointer rounded-lg bg-emerald-400 px-2.5 py-1 text-[10px] font-bold text-slate-950 hover:bg-emerald-300"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void runGroupAction(async () => {
                                await daemonApi.reviewGroupJoinRequest(activeGroup.id, req.id, {
                                  decision: 'reject',
                                });
                                await onGroupsChanged();
                                await loadGroupDetail(activeGroup.id);
                              }, 'Failed to reject join request')
                            }
                            className="cursor-pointer rounded-lg bg-rose-500/20 px-2.5 py-1 text-[10px] font-bold text-rose-200 hover:bg-rose-500/35"
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* REPORTS MODERATION VIEW */}
          {subView === 'reports' && isAdmin && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                  <AlertTriangle size={11} />
                  <span>Abuse & Safety Reports</span>
                </span>
                <button
                  type="button"
                  disabled={loadingReports}
                  onClick={() => void loadGroupReports(activeGroup.id)}
                  className="cursor-pointer rounded-lg border border-white/10 bg-white/[0.05] px-2 py-0.5 text-[10px] text-slate-300 hover:bg-white/[0.1]"
                >
                  {loadingReports ? 'Refreshing…' : 'Refresh'}
                </button>
              </div>

              {reports.length === 0 ? (
                <p className="text-[11px] text-slate-400">
                  No reports submitted for this group.
                </p>
              ) : (
                <div className="cozy-scroll max-h-[44vh] space-y-1.5 overflow-y-auto pr-0.5">
                  {reports.map((rep) => {
                    const linkedMessage = rep.messageId
                      ? messages.find((m) => m.id === rep.messageId)
                      : undefined;
                    return (
                      <div
                        key={rep.id}
                        className="select-text cursor-text space-y-1.5 rounded-xl border border-white/[0.08] bg-white/[0.03] p-2.5 text-[11px]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-white">
                            {rep.targetHandle}{' '}
                            <span className="font-normal text-slate-400">
                              reported by {rep.reporterHandle}
                            </span>
                          </span>
                          <div className="flex items-center gap-1">
                            <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-200">
                              {rep.reason}
                            </span>
                            <span
                              className={cn(
                                'rounded px-1.5 py-0.5 text-[9px] font-bold uppercase',
                                rep.status === 'open'
                                  ? 'bg-rose-500/20 text-rose-200'
                                  : rep.status === 'actioned'
                                    ? 'bg-emerald-500/20 text-emerald-200'
                                    : 'bg-slate-500/20 text-slate-300',
                              )}
                            >
                              {rep.status}
                            </span>
                          </div>
                        </div>

                        {rep.details && (
                          <p className="text-[11px] text-slate-200">{rep.details}</p>
                        )}
                        {linkedMessage && (
                          <p className="truncate rounded bg-black/30 px-2 py-1 text-[10px] text-slate-400">
                            Msg: {linkedMessage.body}
                          </p>
                        )}

                        {rep.status === 'open' && (
                          <div className="flex flex-wrap justify-end gap-1 pt-1">
                            <button
                              type="button"
                              disabled={resolvingReportId === rep.id}
                              onClick={() => void handleResolveReport(rep.id, 'dismiss')}
                              className="cursor-pointer rounded-lg bg-white/[0.08] px-2 py-1 text-[9.5px] font-semibold text-slate-200 hover:bg-white/[0.14] disabled:opacity-40"
                            >
                              Dismiss
                            </button>
                            {rep.messageId && (
                              <button
                                type="button"
                                disabled={resolvingReportId === rep.id}
                                onClick={() => void handleResolveReport(rep.id, 'delete_message')}
                                className="cursor-pointer rounded-lg bg-amber-500/20 px-2 py-1 text-[9.5px] font-semibold text-amber-200 hover:bg-amber-500/35 disabled:opacity-40"
                              >
                                Delete Msg
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={resolvingReportId === rep.id}
                              onClick={() => void handleResolveReport(rep.id, 'mute')}
                              className="cursor-pointer rounded-lg bg-rose-500/20 px-2 py-1 text-[9.5px] font-semibold text-rose-200 hover:bg-rose-500/35 disabled:opacity-40"
                            >
                              Mute
                            </button>
                            <button
                              type="button"
                              disabled={resolvingReportId === rep.id}
                              onClick={() => void handleResolveReport(rep.id, 'ban')}
                              className="cursor-pointer rounded-lg bg-rose-600/35 px-2 py-1 text-[9.5px] font-bold text-rose-100 hover:bg-rose-600/55 disabled:opacity-40"
                            >
                              Ban & Rotate Key
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* SETTINGS VIEW */}
          {subView === 'settings' && (
            <div className="space-y-2">
              <input
                type="text"
                disabled={!isAdmin}
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                placeholder="Group name"
                className="w-full rounded-xl bg-[var(--surface-card)] px-2.5 py-1.5 text-[11px] text-white border border-white/10"
              />
              <input
                type="text"
                disabled={!isAdmin}
                value={editTopic}
                onChange={(e) => setEditTopic(e.target.value)}
                placeholder="Group topic"
                className="w-full rounded-xl bg-[var(--surface-card)] px-2.5 py-1.5 text-[11px] text-white border border-white/10"
              />
              <input
                type="text"
                disabled={!isAdmin}
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
                placeholder="Description"
                className="w-full rounded-xl bg-[var(--surface-card)] px-2.5 py-1.5 text-[11px] text-white border border-white/10"
              />
              {/* Visibility Picker: Private vs Public */}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              disabled={!isAdmin}
              onClick={() => setEditVisibility('private')}
              className={cn(
                'flex cursor-pointer flex-col items-start gap-0.5 rounded-xl border p-2 text-left transition disabled:cursor-not-allowed disabled:opacity-60',
                editVisibility === 'private'
                  ? 'border-sky-400/60 bg-sky-400/12 text-white'
                  : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.06]',
              )}
            >
              <span className="inline-flex items-center gap-1 text-[10.5px] font-bold">
                <Lock size={10} /> Private
              </span>
              <span className="text-[9.5px] leading-snug text-slate-400">
                Only members can see messages. Outsiders see description &amp; Request to Join.
              </span>
            </button>
            <button
              type="button"
              disabled={!isAdmin}
              onClick={() => setEditVisibility('public')}
              className={cn(
                'flex cursor-pointer flex-col items-start gap-0.5 rounded-xl border p-2 text-left transition disabled:cursor-not-allowed disabled:opacity-60',
                editVisibility === 'public'
                  ? 'border-emerald-400/60 bg-emerald-400/12 text-white'
                  : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.06]',
              )}
            >
              <span className="inline-flex items-center gap-1 text-[10.5px] font-bold">
                <Globe size={10} /> Public
              </span>
              <span className="text-[9.5px] leading-snug text-slate-400">
                Anyone can read messages &amp; see who wrote what. Join to post.
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[10px] text-slate-300">
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={!isAdmin}
                    checked={editRequireApproval}
                    onChange={(e) => setEditRequireApproval(e.target.checked)}
                  />
                  <span>Require Join Approval</span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={!isAdmin}
                    checked={editAllowAgentDiscussion}
                    onChange={(e) => setEditAllowAgentDiscussion(e.target.checked)}
                  />
                  <span>Allow Multi-Agent Discussion</span>
                </label>
                <label className="inline-flex items-center gap-1">
                  <span>Max Agent Turns:</span>
                  <select
                    disabled={!isAdmin}
                    value={editMaxAgentTurns}
                    onChange={(e) => setEditMaxAgentTurns(Number(e.target.value))}
                    className="rounded bg-[var(--surface-card)] px-1.5 py-0.5 text-white border border-white/10"
                  >
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="inline-flex items-center gap-1">
                  <span>Slow mode (s):</span>
                  <input
                    type="number"
                    min={0}
                    max={300}
                    disabled={!isAdmin}
                    value={editSlowModeSeconds}
                    onChange={(e) =>
                      setEditSlowModeSeconds(Math.max(0, Math.min(300, Number(e.target.value) || 0)))
                    }
                    className="w-14 rounded bg-[var(--surface-card)] px-1.5 py-0.5 text-white border border-white/10"
                  />
                </label>
                <label className="inline-flex items-center gap-1">
                  <span>Max members:</span>
                  <input
                    type="number"
                    min={2}
                    max={500}
                    disabled={!isAdmin}
                    value={editMaxMembers}
                    onChange={(e) =>
                      setEditMaxMembers(Math.max(2, Math.min(500, Number(e.target.value) || 250)))
                    }
                    className="w-16 rounded bg-[var(--surface-card)] px-1.5 py-0.5 text-white border border-white/10"
                  />
                </label>
              </div>
              <div className="flex items-center justify-between pt-1">
                {isOwner ? (
                  <button
                    type="button"
                    onClick={() =>
                      void runGroupAction(async () => {
                        await daemonApi.deleteGroup(activeGroup.id);
                        await onGroupsChanged();
                      }, 'Failed to delete group')
                    }
                    className="inline-flex cursor-pointer items-center gap-1 rounded-xl bg-rose-500/20 px-2.5 py-1 text-[10px] font-bold text-rose-200 hover:bg-rose-500/35"
                  >
                    <Trash2 size={10} /> Delete Group
                  </button>
                ) : (
                  <span />
                )}
                {isAdmin && (
                  <button
                    type="button"
                    disabled={savingSettings || !editName.trim()}
                    onClick={() => {
                      setSavingSettings(true);
                      void runGroupAction(async () => {
                        await daemonApi.updateGroup(activeGroup.id, {
                          name: editName.trim(),
                          topic: editTopic.trim(),
                          description: editDesc.trim(),
                          visibility: editVisibility,
                          requireJoinApproval: editRequireApproval,
                          allowAgentDiscussion: editAllowAgentDiscussion,
                          maxAgentTurns: editMaxAgentTurns,
                          slowModeSeconds: editSlowModeSeconds,
                          maxMembers: editMaxMembers,
                        });
                        await onGroupsChanged();
                      }, 'Failed to save settings').finally(() => setSavingSettings(false));
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-xl px-3 py-1 text-[10px] font-bold text-slate-950"
                    style={{ background: theme.accentHex }}
                  >
                    <Settings2 size={10} />
                    <span>{savingSettings ? 'Saving…' : 'Save Settings'}</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {readerMsg && (() => {
        const readerReplyParent = readerMsg.replyToMessageId
          ? messages.find((m) => m.id === readerMsg.replyToMessageId)
          : undefined;
        const readerRun = readerMsg.handoffItemId
          ? runs.find((r) => r.itemId === readerMsg.handoffItemId)
          : undefined;
        const readerHandoff =
          readerMsg.kind === 'handoff' ? parseHandoffMessage(readerMsg.body) : undefined;
        const readerTarget =
          readerReplyParent?.senderHandle ??
          readerHandoff?.targetHandle ??
          (activeGroup
            ? extractPrimaryMention(readerMsg.body, activeGroup.members, readerMsg.senderHandle)
            : undefined);

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Message Reader"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
            onClick={() => setReaderMsg(null)}
          >
            <div
              className="flex max-h-[82vh] w-full max-w-2xl flex-col gap-3 rounded-2xl border border-white/15 bg-[var(--surface-popover)] p-4 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-bold text-white">{readerMsg.senderHandle}</span>
                  {readerTarget && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.06] px-1.5 py-0.5 text-[10.5px] font-semibold text-teal-200">
                      <ArrowRight size={10} />
                      <span>{readerTarget}</span>
                    </span>
                  )}
                  <span className="font-mono-axiom text-[10px] text-slate-400">
                    {formatTimeShort(readerMsg.createdAt)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setReaderMsg(null)}
                  className="cursor-pointer rounded-lg p-1 text-slate-400 hover:bg-white/[0.08] hover:text-white"
                  title="Close reader"
                >
                  <X size={14} />
                </button>
              </div>

              {readerReplyParent && (
                <div className="rounded-xl border border-teal-400/25 bg-black/30 px-3 py-2 text-[11px] text-slate-300">
                  <span className="font-semibold text-teal-200">
                    Replying to {readerReplyParent.senderHandle}:
                  </span>{' '}
                  {readerReplyParent.body}
                </div>
              )}

              <div className="cozy-scroll select-text cursor-text flex-1 space-y-3 overflow-y-auto pr-1">
                <pre className="whitespace-pre-wrap break-words font-sans text-[13px] leading-[1.65] text-slate-100">
                  {readerHandoff ? readerHandoff.instructions : readerMsg.body}
                </pre>

                {readerRun?.output && (
                  <div className="rounded-xl border border-teal-400/25 bg-[var(--surface-input)] p-3">
                    <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-teal-300">
                      Handoff Run Output ({readerRun.status} · {readerRun.stepsUsed}/{readerRun.maxSteps})
                    </div>
                    <pre className="whitespace-pre-wrap break-words font-sans text-[12.5px] leading-relaxed text-slate-200">
                      {readerRun.output}
                    </pre>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-white/10 pt-2.5">
                <button
                  type="button"
                  onClick={() => void writeTauriClipboardText(readerMsg.body)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-white/10 bg-white/[0.06] px-3 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-white/[0.12]"
                >
                  <Copy size={11} />
                  <span>Copy</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReplyTo(readerMsg);
                    setReaderMsg(null);
                  }}
                  className="cursor-pointer rounded-xl px-3 py-1.5 text-[11px] font-bold text-slate-950"
                  style={{ background: `linear-gradient(135deg, ${theme.accentHex}, ${theme.secondaryHex})` }}
                >
                  Reply
                </button>
              </div>
            </div>
          </div>
        );
      })()}
      {lightboxImage &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[99999] flex flex-col bg-black/92 backdrop-blur-md"
            onClick={() => setLightboxImage(null)}
          >
            <div
              className="flex items-center justify-between gap-3 border-b border-white/10 bg-black/60 px-4 py-2.5 text-xs text-white"
              onClick={(e) => e.stopPropagation()}
            >
              <span className="truncate font-semibold">{lightboxImage.name ?? 'Image'}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    triggerFileSaveAs(lightboxImage.url, lightboxImage.name ?? 'image.webp')
                  }
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-semibold text-white hover:bg-white/20"
                >
                  <Download size={12} />
                  <span>Save As</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  aria-label="Close full screen preview"
                  className="cursor-pointer rounded-xl border border-white/15 bg-white/10 p-1.5 text-white hover:bg-white/20"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center p-4">
              <img
                src={lightboxImage.url}
                alt={lightboxImage.name ?? 'Full screen image preview'}
                onClick={(e) => e.stopPropagation()}
                onContextMenu={(e) =>
                  openFileSaveContextMenu(e, lightboxImage.url, lightboxImage.name ?? 'image.webp')
                }
                className="max-h-full max-w-full rounded-xl object-contain shadow-2xl"
              />
            </div>
          </div>,
          document.body,
        )}

      {fileContextMenu &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100000]"
            onClick={() => setFileContextMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setFileContextMenu(null);
            }}
          >
            <div
              className="fixed min-w-[148px] rounded-xl border border-white/15 bg-[var(--surface-popover)] p-1 shadow-2xl backdrop-blur-xl"
              style={{
                left: Math.min(fileContextMenu.x, window.innerWidth - 165),
                top: Math.min(fileContextMenu.y, window.innerHeight - 64),
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => {
                  triggerFileSaveAs(fileContextMenu.url, fileContextMenu.name);
                  setFileContextMenu(null);
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] font-semibold text-[var(--text-primary)] hover:bg-white/10"
              >
                <Download size={12} />
                <span>Save As…</span>
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
