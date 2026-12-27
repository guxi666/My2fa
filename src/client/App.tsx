import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  Download,
  Folder,
  FolderPlus,
  KeyRound,
  LayoutGrid,
  List,
  Lock,
  Menu,
  Pin,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AccountInput,
  AccountRecord,
  AuthStatusResponse,
  GroupRecord,
} from '../shared/types';
import { ApiError, api } from './lib/api';
import { LoginScreen } from './components/LoginScreen';
import { AccountCard } from './components/AccountCard';
import { AccountModal } from './components/AccountModal';
import { QrCodeModal } from './components/QrCodeModal';
import { ImportExportModal } from './components/ImportExportModal';
import { SecuritySettingsModal } from './components/SecuritySettingsModal';

type QuickFilter = 'all' | 'pinned' | 'with_totp' | 'without_totp';
type SortMode = 'default' | 'title_asc' | 'created_desc';

const AUTO_LOCK_STORAGE_KEY = 'cf_2fa_vault_autolock_min';

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [savedGroups, setSavedGroups] = useState<GroupRecord[]>([]);
  const [loadingVault, setLoadingVault] = useState(true);

  // Manual group creation in sidebar
  const [addingGroup, setAddingGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [creatingGroupBusy, setCreatingGroupBusy] = useState(false);

  // Live 1-second clock shared by all TotpBadges
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Filters & view state
  const [searchQuery, setSearchQuery] = useState('');
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [sortMode, setSortMode] = useState<SortMode>('default');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Batch selection
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Modals
  const [editingAccount, setEditingAccount] = useState<AccountRecord | null | undefined>(
    undefined
  );
  const [qrAccount, setQrAccount] = useState<AccountRecord | null>(null);
  const [ioModalTab, setIoModalTab] = useState<'import' | 'export' | null>(null);
  const [securityModalOpen, setSecurityModalOpen] = useState(false);

  // Auto-lock minutes (0 = disabled)
  const [autoLockMin, setAutoLockMin] = useState<number>(() => {
    const saved = Number(localStorage.getItem(AUTO_LOCK_STORAGE_KEY) ?? '15');
    return Number.isFinite(saved) && saved >= 0 ? saved : 15;
  });

  // Toast
  const [toast, setToast] = useState<string>('');
  const toastTimerRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(''), 2400);
  }, []);

  const handleLock = useCallback(
    async (reason?: string) => {
      try {
        await api.logout();
      } catch {
        // Ignore network errors when locking
      }
      setAccounts([]);
      setSavedGroups([]);
      setSelectedIds(new Set());
      setSelectionMode(false);
      setEditingAccount(undefined);
      setQrAccount(null);
      setIoModalTab(null);
      setSecurityModalOpen(false);
      setAuthStatus((prev) =>
        prev ? { ...prev, authenticated: false } : prev
      );
      if (reason) showToast(reason);
    },
    [showToast]
  );

  const loadVaultData = useCallback(async () => {
    try {
      const [{ accounts: accList }, { groups: grpList }] = await Promise.all([
        api.listAccounts(),
        api.listGroups(),
      ]);
      setAccounts(accList);
      setSavedGroups(grpList);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleLock('会话已过期，请重新解锁');
      } else {
        showToast(err instanceof Error ? err.message : '加载数据失败');
      }
    }
  }, [handleLock, showToast]);

  // Initial auth check
  useEffect(() => {
    let active = true;
    api
      .getAuthStatus()
      .then(async (status) => {
        if (!active) return;
        setAuthStatus(status);
        if (status.authenticated) {
          await loadVaultData();
        }
      })
      .catch(() => {
        if (!active) return;
        setAuthStatus({
          authenticated: false,
          configured: true,
          username: 'admin',
          missingSecrets: [],
        });
      })
      .finally(() => {
        if (active) setLoadingVault(false);
      });

    return () => {
      active = false;
    };
  }, [loadVaultData]);

  // Shared 1-second ticker for TOTP countdowns
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Idle auto-lock timer
  useEffect(() => {
    if (!authStatus?.authenticated || autoLockMin <= 0) return;

    let timerId = window.setTimeout(() => {
      void handleLock(`闲置超过 ${autoLockMin} 分钟，已自动锁定保险箱`);
    }, autoLockMin * 60 * 1000);

    const resetTimer = () => {
      window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        void handleLock(`闲置超过 ${autoLockMin} 分钟，已自动锁定保险箱`);
      }, autoLockMin * 60 * 1000);
    };

    const events = ['mousemove', 'keydown', 'click', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));

    return () => {
      window.clearTimeout(timerId);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [authStatus?.authenticated, autoLockMin, handleLock]);

  // Keyboard shortcuts: / or Ctrl+K focuses search, Escape closes modals
  useEffect(() => {
    if (!authStatus?.authenticated) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape') {
        if (qrAccount) setQrAccount(null);
        else if (securityModalOpen) setSecurityModalOpen(false);
        else if (editingAccount !== undefined) setEditingAccount(undefined);
        else if (ioModalTab) setIoModalTab(null);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authStatus?.authenticated, editingAccount, qrAccount, ioModalTab, securityModalOpen]);

  // Merge persistent groups + any group_names present on accounts
  const groupStats = useMemo(() => {
    const countMap = new Map<string, number>();
    countMap.set('默认分组', 0);
    for (const g of savedGroups) {
      if (!countMap.has(g.name)) countMap.set(g.name, 0);
    }
    for (const a of accounts) {
      countMap.set(a.groupName, (countMap.get(a.groupName) ?? 0) + 1);
    }
    return Array.from(countMap.entries()).sort((a, b) => {
      if (a[0] === '默认分组') return -1;
      if (b[0] === '默认分组') return 1;
      return 0;
    });
  }, [accounts, savedGroups]);

  const allGroupNames = useMemo(() => groupStats.map(([name]) => name), [groupStats]);

  const tagStats = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of accounts) {
      for (const t of a.tags) {
        map.set(t, (map.get(t) ?? 0) + 1);
      }
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [accounts]);

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = accounts.filter((a) => {
      if (quickFilter === 'pinned' && !a.isPinned) return false;
      if (quickFilter === 'with_totp' && !a.hasTotp) return false;
      if (quickFilter === 'without_totp' && a.hasTotp) return false;
      if (selectedGroup && a.groupName !== selectedGroup) return false;
      if (selectedTag && !a.tags.includes(selectedTag)) return false;

      if (!q) return true;
      const haystack = [
        a.title,
        a.issuer,
        a.groupName,
        a.username,
        a.email,
        a.url,
        a.notes,
        ...a.tags,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });

    if (sortMode === 'title_asc') {
      return [...list].sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
    }
    if (sortMode === 'created_desc') {
      return [...list].sort((a, b) => b.createdAt - a.createdAt);
    }
    return [...list].sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    });
  }, [accounts, quickFilter, selectedGroup, selectedTag, searchQuery, sortMode]);

  const handleCopy = useCallback(
    async (text: string, label: string) => {
      try {
        await navigator.clipboard.writeText(text);
        showToast(`已复制${label}`);
      } catch {
        showToast('剪贴板写入受限，请手动复制');
      }
    },
    [showToast]
  );

  const handleCreateGroup = useCallback(
    async (name: string): Promise<string> => {
      const { group } = await api.createGroup(name);
      setSavedGroups((prev) =>
        prev.some((g) => g.name === group.name) ? prev : [...prev, group]
      );
      showToast(`已创建分组「${group.name}」`);
      return group.name;
    },
    [showToast]
  );

  const handleSidebarAddGroup = async () => {
    const trimmed = newGroupName.trim();
    if (!trimmed) return;
    setCreatingGroupBusy(true);
    try {
      await handleCreateGroup(trimmed);
      setNewGroupName('');
      setAddingGroup(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '新建分组失败');
    } finally {
      setCreatingGroupBusy(false);
    }
  };

  const handleDeleteGroup = async (groupName: string) => {
    if (groupName === '默认分组') return;
    const count = groupStats.find(([g]) => g === groupName)?.[1] ?? 0;
    const msg =
      count > 0
        ? `确定删除分组「${groupName}」吗？\n该分组下的 ${count} 条账号会自动移回「默认分组」，不会丢失。`
        : `确定删除空分组「${groupName}」吗？`;
    if (!window.confirm(msg)) return;

    try {
      await api.deleteGroup(groupName);
      if (selectedGroup === groupName) setSelectedGroup(null);
      await loadVaultData();
      showToast(`已删除分组「${groupName}」`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '删除分组失败');
    }
  };

  const handleSaveAccount = async (input: AccountInput, editId?: string) => {
    if (editId) {
      const { account } = await api.updateAccount(editId, input);
      setAccounts((prev) => prev.map((a) => (a.id === editId ? account : a)));
      showToast('账号已加密更新');
    } else {
      const { account } = await api.createAccount(input);
      setAccounts((prev) => [account, ...prev]);
      showToast('新账号已加密保存');
    }
    const { groups } = await api.listGroups();
    setSavedGroups(groups);
  };

  const handleTogglePin = async (account: AccountRecord) => {
    const nextPinned = !account.isPinned;
    setAccounts((prev) =>
      prev.map((a) => (a.id === account.id ? { ...a, isPinned: nextPinned } : a))
    );
    try {
      await api.togglePin(account.id, nextPinned);
    } catch {
      await loadVaultData();
    }
  };

  const handleDeleteAccount = async (account: AccountRecord) => {
    const ok = window.confirm(
      `确定彻底删除「${account.title}」吗？\n删除后无法恢复（建议提前导出加密备份）。`
    );
    if (!ok) return;
    try {
      await api.deleteAccount(account.id);
      setAccounts((prev) => prev.filter((a) => a.id !== account.id));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(account.id);
        return next;
      });
      showToast('已删除账号');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '删除失败');
    }
  };

  const handleBulkDelete = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    const ok = window.confirm(
      `确定批量删除选中的 ${ids.length} 条账号吗？删除后无法恢复。`
    );
    if (!ok) return;
    try {
      const res = await api.bulkDeleteAccounts(ids);
      setAccounts((prev) => prev.filter((a) => !selectedIds.has(a.id)));
      setSelectedIds(new Set());
      setSelectionMode(false);
      showToast(`已批量删除 ${res.deleted} 条账号`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '批量删除失败');
    }
  };

  if (loadingVault || !authStatus) {
    return (
      <div className="min-h-screen relative flex items-center justify-center text-[#365378] text-sm font-medium">
        <div className="apple-backdrop" />
        <div className="px-5 py-3 rounded-full glass-card">正在连接加密保险箱...</div>
      </div>
    );
  }

  if (!authStatus.authenticated) {
    return (
      <>
        <LoginScreen
          status={authStatus}
          onSuccess={async (username, sessionExpiresAt) => {
            setAuthStatus({
              authenticated: true,
              configured: true,
              username,
              missingSecrets: [],
              sessionExpiresAt,
            });
            await loadVaultData();
          }}
        />
        {toast && (
          <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 rounded-full glass-modal px-5 py-2 text-xs font-semibold text-[#0f2744]">
            {toast}
          </div>
        )}
      </>
    );
  }

  const totpCount = accounts.filter((a) => a.hasTotp).length;
  const pinnedCount = accounts.filter((a) => a.isPinned).length;

  const sidebarContent = (
    <div className="flex flex-col h-full">
      {/* Brand */}
      <div className="px-4 py-4 border-b border-white/70 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <img
            src="/logo.png"
            alt="My2fa"
            className="w-9 h-9 rounded-xl object-cover shadow-sm border border-white/80"
          />
          <div>
            <div className="text-sm font-bold text-[#0f2744] leading-tight tracking-tight">
              My2fa
            </div>
            <div className="text-[11px] text-[#556e8f]">
              {authStatus.username} · AES-256
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="lg:hidden p-1.5 rounded-full text-[#5c7699] hover:text-[#0f2744]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {/* Quick filters */}
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => {
              setQuickFilter('all');
              setSelectedGroup(null);
              setSelectedTag(null);
              setSidebarOpen(false);
            }}
            className={`w-full flex items-center justify-between px-3.5 py-2 rounded-full text-xs font-semibold transition cursor-pointer ${
              quickFilter === 'all' && !selectedGroup && !selectedTag
                ? 'apple-btn-primary'
                : 'text-[#284a75] hover:bg-white/65'
            }`}
          >
            <span className="flex items-center gap-2">
              <KeyRound className="w-3.5 h-3.5" />
              全部账号
            </span>
            <span className="text-[11px] opacity-80">{accounts.length}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setQuickFilter('pinned');
              setSelectedGroup(null);
              setSelectedTag(null);
              setSidebarOpen(false);
            }}
            className={`w-full flex items-center justify-between px-3.5 py-2 rounded-full text-xs font-semibold transition cursor-pointer ${
              quickFilter === 'pinned'
                ? 'apple-btn-primary'
                : 'text-[#284a75] hover:bg-white/65'
            }`}
          >
            <span className="flex items-center gap-2">
              <Pin className="w-3.5 h-3.5" />
              置顶常用
            </span>
            <span className="text-[11px] opacity-80">{pinnedCount}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setQuickFilter('with_totp');
              setSelectedGroup(null);
              setSelectedTag(null);
              setSidebarOpen(false);
            }}
            className={`w-full flex items-center justify-between px-3.5 py-2 rounded-full text-xs font-semibold transition cursor-pointer ${
              quickFilter === 'with_totp'
                ? 'apple-btn-primary'
                : 'text-[#284a75] hover:bg-white/65'
            }`}
          >
            <span className="flex items-center gap-2">
              <ShieldCheck className="w-3.5 h-3.5" />
              含 2FA 令牌
            </span>
            <span className="text-[11px] opacity-80">{totpCount}</span>
          </button>
        </div>

        {/* Groups with manual Add & Delete */}
        <div>
          <div className="px-2 mb-2 flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#5b7598]">
              分组目录
            </span>
            <button
              type="button"
              onClick={() => setAddingGroup((v) => !v)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/75 hover:bg-white border border-[#c6dbf5] text-[11px] font-semibold text-[#2d60c7] transition cursor-pointer"
            >
              <FolderPlus className="w-3 h-3" />
              新建
            </button>
          </div>

          {addingGroup && (
            <div className="mb-2.5 p-2 rounded-2xl bg-white/80 border border-[#c6dbf5] space-y-2 shadow-xs">
              <input
                type="text"
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleSidebarAddGroup();
                  } else if (e.key === 'Escape') {
                    setAddingGroup(false);
                    setNewGroupName('');
                  }
                }}
                placeholder="输入新分组名称..."
                autoFocus
                className="w-full rounded-xl glass-input px-2.5 py-1.5 text-xs"
              />
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setAddingGroup(false);
                    setNewGroupName('');
                  }}
                  className="px-2.5 py-1 rounded-full text-[11px] text-[#5c7699] hover:bg-[#eaf2fc] cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={creatingGroupBusy || !newGroupName.trim()}
                  onClick={() => void handleSidebarAddGroup()}
                  className="px-3 py-1 rounded-full apple-btn-primary disabled:opacity-50 text-[11px] font-semibold cursor-pointer"
                >
                  保存
                </button>
              </div>
            </div>
          )}

          <div className="space-y-1">
            {groupStats.map(([group, count]) => {
              const active = selectedGroup === group;
              return (
                <div
                  key={group}
                  className={`group/row flex items-center gap-1 rounded-full px-3 py-1.5 transition ${
                    active ? 'apple-btn-primary' : 'text-[#284a75] hover:bg-white/65'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setQuickFilter('all');
                      setSelectedTag(null);
                      setSelectedGroup(active ? null : group);
                      setSidebarOpen(false);
                    }}
                    className="flex-1 flex items-center justify-between text-xs font-medium min-w-0 cursor-pointer"
                  >
                    <span className="flex items-center gap-2 truncate">
                      <Folder className="w-3.5 h-3.5 shrink-0 opacity-80" />
                      <span className="truncate">{group}</span>
                    </span>
                    <span className="text-[11px] opacity-80 ml-1">{count}</span>
                  </button>

                  {group !== '默认分组' && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDeleteGroup(group);
                      }}
                      title={`删除分组「${group}」`}
                      className={`p-1 rounded-full opacity-0 group-hover/row:opacity-100 transition cursor-pointer ${
                        active
                          ? 'hover:bg-white/20 text-white'
                          : 'hover:bg-rose-100 text-[#6d85a6] hover:text-rose-600'
                      }`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Tags */}
        {tagStats.length > 0 && (
          <div>
            <div className="px-2 mb-2 text-[11px] font-bold uppercase tracking-wider text-[#5b7598]">
              标签筛选
            </div>
            <div className="flex flex-wrap gap-1.5 px-1">
              {tagStats.map(([tag, count]) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => {
                    setQuickFilter('all');
                    setSelectedGroup(null);
                    setSelectedTag(selectedTag === tag ? null : tag);
                    setSidebarOpen(false);
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium transition cursor-pointer ${
                    selectedTag === tag
                      ? 'apple-btn-primary'
                      : 'bg-white/75 text-[#345680] hover:bg-white border border-[#c8dcf4]'
                  }`}
                >
                  <Tag className="w-2.5 h-2.5" />
                  {tag}
                  <span className="opacity-70">{count}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Sidebar security footer */}
      <div className="p-3.5 border-t border-white/70 space-y-2.5">
        <div className="flex items-center justify-between px-1 text-[11px] font-medium text-[#4f698c]">
          <span>闲置自动锁定</span>
          <select
            value={autoLockMin}
            onChange={(e) => {
              const val = Number(e.target.value);
              setAutoLockMin(val);
              localStorage.setItem(AUTO_LOCK_STORAGE_KEY, String(val));
            }}
            className="rounded-full glass-input px-2.5 py-0.5 text-[11px] cursor-pointer"
          >
            <option value={5}>5 分钟</option>
            <option value={15}>15 分钟</option>
            <option value={30}>30 分钟</option>
            <option value={60}>60 分钟</option>
            <option value={0}>关闭</option>
          </select>
        </div>
        <button
          type="button"
          onClick={() => {
            setSecurityModalOpen(true);
            setSidebarOpen(false);
          }}
          className="w-full inline-flex items-center justify-center gap-1.5 rounded-full apple-btn-secondary py-2 text-xs font-semibold cursor-pointer"
        >
          <Settings className="w-3.5 h-3.5 text-[#4f82ff]" />
          修改账号密码
        </button>
        <button
          type="button"
          onClick={() => handleLock('保险箱已安全锁定')}
          className="w-full inline-flex items-center justify-center gap-1.5 rounded-full apple-btn-secondary hover:text-rose-600 hover:border-rose-300 py-2 text-xs font-semibold cursor-pointer"
        >
          <Lock className="w-3.5 h-3.5" />
          立即锁定退出
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen relative flex text-[#0f2744]">
      <div className="apple-backdrop" />

      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 glass-sidebar sticky top-0 h-screen z-20">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="w-72 max-w-[82vw] glass-modal h-full">
            {sidebarContent}
          </div>
          <div
            className="flex-1 bg-[#0f2744]/25 backdrop-blur-xs"
            onClick={() => setSidebarOpen(false)}
          />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Frosted Bar (Blog style) */}
        <header className="sticky top-0 z-20 glass-topbar px-4 sm:px-6 py-3.5">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-full apple-btn-secondary"
              aria-label="打开菜单"
            >
              <Menu className="w-4 h-4" />
            </button>

            {/* Blog-style pill Search */}
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-[#6d85a6] absolute left-4 top-1/2 -translate-y-1/2" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="秒搜服务名、账号、邮箱、网址、标签或备注... (按 / 聚焦)"
                className="w-full rounded-full glass-input pl-10 pr-9 py-2 text-sm"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6d85a6] hover:text-[#0f2744] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Action Pills */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIoModalTab('import')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full apple-btn-secondary text-xs font-semibold cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-[#4f82ff]" />
                <span className="hidden sm:inline">导入</span>
              </button>

              <button
                type="button"
                onClick={() => setIoModalTab('export')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full apple-btn-secondary text-xs font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-emerald-600" />
                <span className="hidden sm:inline">备份</span>
              </button>

              <button
                type="button"
                onClick={() => setEditingAccount(null)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full apple-btn-primary text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                新增账号
              </button>
            </div>
          </div>

          {/* Sub-toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-3 border-t border-white/70 text-xs">
            <div className="flex items-center gap-2 text-[#4b668a]">
              <span>
                共显示 <strong className="text-[#0f2744]">{filteredAccounts.length}</strong> 条
              </span>
              {selectedGroup && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#e4f0ff] border border-[#bfd8f8] text-[#2456ab] font-medium">
                  分组：{selectedGroup}
                  <button
                    type="button"
                    onClick={() => setSelectedGroup(null)}
                    className="cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
              {selectedTag && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#e4f0ff] border border-[#bfd8f8] text-[#2456ab] font-medium">
                  标签：#{selectedTag}
                  <button
                    type="button"
                    onClick={() => setSelectedTag(null)}
                    className="cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {selectionMode && selectedIds.size > 0 && (
                <button
                  type="button"
                  onClick={handleBulkDelete}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-600 font-semibold cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  删除已选 ({selectedIds.size})
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setSelectionMode((v) => !v);
                  setSelectedIds(new Set());
                }}
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium transition cursor-pointer ${
                  selectionMode ? 'apple-btn-primary' : 'apple-btn-secondary'
                }`}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                批量管理
              </button>

              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                className="rounded-full glass-input px-3 py-1 text-xs font-medium cursor-pointer"
              >
                <option value="default">置顶 + 最近更新</option>
                <option value="title_asc">按名称 A-Z</option>
                <option value="created_desc">按创建时间</option>
              </select>

              <div className="inline-flex rounded-full border border-[#c6dbf3] bg-white/75 p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  className={`p-1.5 rounded-full cursor-pointer transition ${
                    viewMode === 'grid'
                      ? 'apple-btn-primary'
                      : 'text-[#5b7699] hover:text-[#0f2744]'
                  }`}
                  title="卡片视图"
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  className={`p-1.5 rounded-full cursor-pointer transition ${
                    viewMode === 'list'
                      ? 'apple-btn-primary'
                      : 'text-[#5b7699] hover:text-[#0f2744]'
                  }`}
                  title="紧凑列表视图"
                >
                  <List className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </header>

        {/* Accounts Grid / List */}
        <main className="flex-1 p-4 sm:p-6">
          {filteredAccounts.length === 0 ? (
            <div className="max-w-md mx-auto text-center py-16 px-6 mt-6 rounded-[26px] glass-card space-y-4">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-[#eaf3ff] border border-[#c8dcf6] flex items-center justify-center">
                <ShieldCheck className="w-7 h-7 text-[#4f82ff]" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[#0f2744]">
                  {accounts.length === 0
                    ? '保险箱还没有任何账号'
                    : '当前分组或筛选条件下暂无账号'}
                </h3>
                <p className="text-xs text-[#556e8f] mt-1.5 leading-relaxed">
                  {accounts.length === 0
                    ? '你可以先在左侧手动新建分组，再新增账号或直接粘贴导入「账号----密码----2FA」与二维码。'
                    : '你可以直接向该分组添加账号，或清空搜索条件查看全部。'}
                </p>
              </div>
              <div className="flex items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingAccount(null)}
                  className="px-4 py-2 rounded-full apple-btn-primary text-xs font-semibold cursor-pointer"
                >
                  + 新增账号
                </button>
                <button
                  type="button"
                  onClick={() => setIoModalTab('import')}
                  className="px-4 py-2 rounded-full apple-btn-secondary text-xs font-semibold cursor-pointer"
                >
                  批量导入已有 2FA
                </button>
              </div>
            </div>
          ) : viewMode === 'grid' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
              {filteredAccounts.map((acc) => (
                <AccountCard
                  key={acc.id}
                  account={acc}
                  nowMs={nowMs}
                  selected={selectedIds.has(acc.id)}
                  selectionMode={selectionMode}
                  viewMode="grid"
                  onToggleSelect={(id) =>
                    setSelectedIds((prev) => {
                      const next = new Set(prev);
                      if (next.has(id)) next.delete(id);
                      else next.add(id);
                      return next;
                    })
                  }
                  onCopy={handleCopy}
                  onTogglePin={handleTogglePin}
                  onEdit={(a) => setEditingAccount(a)}
                  onShowQr={(a) => setQrAccount(a)}
                  onDelete={handleDeleteAccount}
                />
              ))}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredAccounts.map((acc) => (
                <AccountCard
                  key={acc.id}
                  account={acc}
                  nowMs={nowMs}
                  selected={selectedIds.has(acc.id)}
                  selectionMode={selectionMode}
                  viewMode="list"
                  onToggleSelect={(id) =>
                    setSelectedIds((prev) => {
                      const next = new Set(prev);
                      if (next.has(id)) next.delete(id);
                      else next.add(id);
                      return next;
                    })
                  }
                  onCopy={handleCopy}
                  onTogglePin={handleTogglePin}
                  onEdit={(a) => setEditingAccount(a)}
                  onShowQr={(a) => setQrAccount(a)}
                  onDelete={handleDeleteAccount}
                />
              ))}
            </div>
          )}
        </main>
      </div>

      {/* Modals */}
      {editingAccount !== undefined && (
        <AccountModal
          initialAccount={editingAccount}
          defaultGroupName={selectedGroup ?? '默认分组'}
          existingGroups={allGroupNames}
          onCreateGroup={handleCreateGroup}
          onClose={() => setEditingAccount(undefined)}
          onSave={handleSaveAccount}
        />
      )}

      {qrAccount && (
        <QrCodeModal
          account={qrAccount}
          onClose={() => setQrAccount(null)}
          onCopy={handleCopy}
        />
      )}

      {ioModalTab && (
        <ImportExportModal
          initialTab={ioModalTab}
          accounts={accounts}
          existingGroups={allGroupNames}
          onClose={() => setIoModalTab(null)}
          onImportDone={loadVaultData}
        />
      )}

      {securityModalOpen && (
        <SecuritySettingsModal
          currentUsername={authStatus.username}
          onClose={() => setSecurityModalOpen(false)}
          onUpdated={(newUsername, sessionExpiresAt) => {
            setAuthStatus((prev) =>
              prev ? { ...prev, username: newUsername, sessionExpiresAt } : prev
            );
            showToast(`登录凭据已更新（当前账号：${newUsername}）`);
          }}
        />
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 rounded-full glass-modal px-5 py-2 text-xs font-semibold text-[#0f2744]">
          {toast}
        </div>
      )}
    </div>
  );
}
