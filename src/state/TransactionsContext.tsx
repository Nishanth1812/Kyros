import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';

import {
  getAccountStorage,
  getBudgetStorage,
  getCategoryStorage,
  getDatabaseInstance,
  getGoalStorage,
  getRecurringStorage,
  getTransactionStorage,
} from '../lib/database';
import { accountBalance, netWorth, grossAssets, totalLiabilities, groupTotals, creditUtilisationPct, netWorthDelta30d } from '../lib/accounts';
import { msUntilNextLocalMidnight, todayISO } from '../lib/dates';
import { findDueRecurringTransactions } from '../lib/recurringEngine';
import {
  exportBackupData,
  restoreBackupData,
  type Account,
  type NewAccountInput,
  type Budget,
  type Category,
  type FinancialGoal,
  type KyrosBackupV2,
  type NewBudgetInput,
  type NewCategoryInput,
  type NewGoalInput,
  type NewRecurringInput,
  type NewTransactionInput,
  type RecurringTransaction,
  type RestoreResult,
  type Transaction,
} from '../storage';

type LoadStatus = 'loading' | 'ready' | 'error';

interface TransactionsContextValue {
  accounts: Account[];
  addAccount: (input: NewAccountInput) => Promise<Account>;
  updateAccount: (id: number, input: Partial<NewAccountInput>) => Promise<Account>;
  deleteAccount: (id: number) => Promise<void>;
  accountSummary: { balances: Record<number, number>; netWorth: number; grossAssets: number; totalLiabilities: number; groupTotals: ReturnType<typeof groupTotals>; creditUtilisationPct: number | null; netWorthDelta30d: ReturnType<typeof netWorthDelta30d> };
  transactions: Transaction[];
  categories: Category[];
  activeCategories: Category[];
  budgets: Budget[];
  recurring: RecurringTransaction[];
  dueRecurring: RecurringTransaction[];
  goals: FinancialGoal[];
  status: LoadStatus;
  error: string | null;
  /** Re-read transactions, categories, and budgets without replacing lists with a loader. */
  refresh: () => Promise<void>;
  addTransaction: (input: NewTransactionInput) => Promise<Transaction>;
  updateTransaction: (id: number, input: NewTransactionInput) => Promise<Transaction>;
  /** Deletes the requested row if present; an unknown id is a no-op. */
  deleteTransaction: (id: number) => Promise<void>;
  addCategory: (input: NewCategoryInput) => Promise<Category>;
  renameCategory: (id: number, newName: string) => Promise<Category>;
  archiveCategory: (id: number, isArchived: boolean) => Promise<Category>;
  deleteCategory: (idToDelete: number, targetCategoryId: number) => Promise<{ reassignedCount: number }>;
  addRecurring: (input: NewRecurringInput) => Promise<RecurringTransaction>;
  updateRecurring: (id: number, input: Partial<NewRecurringInput>) => Promise<RecurringTransaction>;
  deleteRecurring: (id: number) => Promise<void>;
  toggleRecurringActive: (id: number, isActive: boolean) => Promise<RecurringTransaction>;
  applyRecurring: (id: number, asOfDate?: string) => Promise<{ transaction: Transaction; nextDueDate: string }>;
  applyAllDueRecurring: () => Promise<number>;
  addGoal: (input: NewGoalInput) => Promise<FinancialGoal>;
  updateGoal: (id: number, input: Partial<NewGoalInput>) => Promise<FinancialGoal>;
  deleteGoal: (id: number) => Promise<void>;
  contributeToGoal: (id: number, deltaMinor: number) => Promise<FinancialGoal>;
  /** Creates or updates the limit for a scope, then refreshes the visible list. */
  saveBudget: (input: NewBudgetInput) => Promise<Budget>;
  /** Deletes the requested row if present; an unknown id is a no-op. */
  deleteBudget: (id: number) => Promise<void>;
  exportBackup: () => Promise<KyrosBackupV2>;
  restoreBackup: (payload: unknown) => Promise<RestoreResult>;
}

const TransactionsContext = createContext<TransactionsContextValue | null>(null);
const RecurringSliceContext = createContext<{
  recurring: RecurringTransaction[];
  dueRecurring: RecurringTransaction[];
  applyAllDueRecurring: () => Promise<number>;
} | null>(null);

function toMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : 'Something went wrong. Please try again.';
}

export function TransactionsProvider({ children }: { children: ReactNode }) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [recurring, setRecurring] = useState<RecurringTransaction[]>([]);
  const [goals, setGoals] = useState<FinancialGoal[]>([]);
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const hasLoaded = useRef(false);
  const applyingDueRef = useRef<Promise<number> | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent || !hasLoaded.current) setStatus('loading');
    setError(null);
    try {
      const [transactionStorage, categoryStorage, budgetStorage, recurringStorage, goalStorage, accountStorage] =
        await Promise.all([
          getTransactionStorage(),
          getCategoryStorage(),
          getBudgetStorage(),
          getRecurringStorage(),
          getGoalStorage(),
          getAccountStorage(),
        ]);
      const [list, categoryList, budgetList, recurringList, goalList, accountList] = await Promise.all([
        transactionStorage.listTransactions(),
        categoryStorage.listCategories(undefined, true),
        budgetStorage.listBudgets(),
        recurringStorage.listRecurring(),
        goalStorage.listGoals(),
        accountStorage.listAccounts(),
      ]);
      hasLoaded.current = true;
      setAccounts(accountList);
      setTransactions(list);
      setCategories(categoryList);
      setBudgets(budgetList);
      setRecurring(recurringList);
      setGoals(goalList);
      setStatus('ready');
    } catch (cause) {
      setError(toMessage(cause));
      setStatus(hasLoaded.current ? 'ready' : 'error');
    }
  }, []);

  const reloadAccounts = useCallback(async () => {
    const storage = await getAccountStorage();
    setAccounts(await storage.listAccounts());
  }, []);
  const addAccount = useCallback(async (input: NewAccountInput) => {
    const created = await (await getAccountStorage()).addAccount(input);
    await reloadAccounts(); return created;
  }, [reloadAccounts]);
  const updateAccount = useCallback(async (id: number, input: Partial<NewAccountInput>) => {
    const updated = await (await getAccountStorage()).updateAccount(id, input);
    await reloadAccounts(); return updated;
  }, [reloadAccounts]);
  const deleteAccount = useCallback(async (id: number) => {
    await (await getAccountStorage()).deleteAccount(id);
    await reloadAccounts();
  }, [reloadAccounts]);

  const reloadTransactions = useCallback(async () => {
    const storage = await getTransactionStorage();
    setTransactions(await storage.listTransactions());
  }, []);

  const reloadCategories = useCallback(async () => {
    const storage = await getCategoryStorage();
    setCategories(await storage.listCategories(undefined, true));
  }, []);

  const reloadBudgets = useCallback(async () => {
    const storage = await getBudgetStorage();
    setBudgets(await storage.listBudgets());
  }, []);

  const reloadRecurring = useCallback(async () => {
    const storage = await getRecurringStorage();
    setRecurring(await storage.listRecurring());
  }, []);

  const reloadGoals = useCallback(async () => {
    const storage = await getGoalStorage();
    setGoals(await storage.listGoals());
  }, []);

  const activeCategories = useMemo(
    () => categories.filter((c) => !c.isArchived),
    [categories]
  );

  // Local calendar date for due-recurring checks. It rolls over at local
  // midnight instead of staying frozen on the day the provider mounted.
  const [todayStr, setTodayStr] = useState(todayISO);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const scheduleRollover = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        setTodayStr(todayISO());
        scheduleRollover();
      }, msUntilNextLocalMidnight());
    };
    scheduleRollover();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        setTodayStr(todayISO());
        scheduleRollover();
      }
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, []);

  const accountSummary = useMemo(() => ({
    balances: Object.fromEntries(accounts.map(a => [a.id, accountBalance(a, transactions)])),
    netWorth: netWorth(accounts, transactions), grossAssets: grossAssets(accounts, transactions),
    totalLiabilities: totalLiabilities(accounts, transactions), groupTotals: groupTotals(accounts, transactions),
    creditUtilisationPct: creditUtilisationPct(accounts, transactions),
    netWorthDelta30d: netWorthDelta30d(accounts, transactions, todayStr),
  }), [accounts, transactions, todayStr]);

  const dueRecurring = useMemo(
    () => findDueRecurringTransactions(recurring, todayStr),
    [recurring, todayStr]
  );

  useEffect(() => {
    void load();
  }, [load]);

  const refresh = useCallback(async () => {
    await load(true);
  }, [load]);

  const addTransaction = useCallback(
    async (input: NewTransactionInput) => {
      const storage = await getTransactionStorage();
      const created = await storage.addTransaction(input);
      hasLoaded.current = true;
      await reloadTransactions();
      return created;
    },
    [reloadTransactions]
  );

  const updateTransaction = useCallback(
    async (id: number, input: NewTransactionInput) => {
      const storage = await getTransactionStorage();
      const updated = await storage.updateTransaction(id, input);
      hasLoaded.current = true;
      await reloadTransactions();
      return updated;
    },
    [reloadTransactions]
  );

  const deleteTransaction = useCallback(
    async (id: number) => {
      const storage = await getTransactionStorage();
      await storage.deleteTransaction(id);
      hasLoaded.current = true;
      await reloadTransactions();
    },
    [reloadTransactions]
  );

  const addCategory = useCallback(
    async (input: NewCategoryInput) => {
      const storage = await getCategoryStorage();
      const created = await storage.createCategory(input);
      hasLoaded.current = true;
      await reloadCategories();
      return created;
    },
    [reloadCategories]
  );

  const renameCategory = useCallback(
    async (id: number, newName: string) => {
      const storage = await getCategoryStorage();
      const updated = await storage.renameCategory(id, newName);
      hasLoaded.current = true;
      await reloadCategories();
      return updated;
    },
    [reloadCategories]
  );

  const archiveCategory = useCallback(
    async (id: number, isArchived: boolean) => {
      const storage = await getCategoryStorage();
      const updated = await storage.archiveCategory(id, isArchived);
      hasLoaded.current = true;
      await reloadCategories();
      return updated;
    },
    [reloadCategories]
  );

  const deleteCategory = useCallback(
    async (idToDelete: number, targetCategoryId: number) => {
      const storage = await getCategoryStorage();
      const result = await storage.deleteCategoryWithReassignment(idToDelete, targetCategoryId);
      hasLoaded.current = true;
      await Promise.all([
        reloadCategories(),
        reloadTransactions(),
        reloadRecurring(),
        reloadBudgets(),
      ]);
      return result;
    },
    [reloadCategories, reloadTransactions, reloadRecurring, reloadBudgets]
  );

  const addRecurring = useCallback(
    async (input: NewRecurringInput) => {
      const storage = await getRecurringStorage();
      const created = await storage.addRecurring(input);
      hasLoaded.current = true;
      await reloadRecurring();
      return created;
    },
    [reloadRecurring]
  );

  const updateRecurring = useCallback(
    async (id: number, input: Partial<NewRecurringInput>) => {
      const storage = await getRecurringStorage();
      const updated = await storage.updateRecurring(id, input);
      hasLoaded.current = true;
      await reloadRecurring();
      return updated;
    },
    [reloadRecurring]
  );

  const deleteRecurring = useCallback(
    async (id: number) => {
      const storage = await getRecurringStorage();
      await storage.deleteRecurring(id);
      hasLoaded.current = true;
      await reloadRecurring();
    },
    [reloadRecurring]
  );

  const toggleRecurringActive = useCallback(
    async (id: number, isActive: boolean) => {
      const storage = await getRecurringStorage();
      const updated = await storage.toggleRecurringActive(id, isActive);
      hasLoaded.current = true;
      await reloadRecurring();
      return updated;
    },
    [reloadRecurring]
  );

  const applyRecurring = useCallback(
    async (id: number, asOfDate?: string) => {
      const storage = await getRecurringStorage();
      const result = await storage.applyRecurring(id, asOfDate);
      hasLoaded.current = true;
      await Promise.all([reloadRecurring(), reloadTransactions()]);
      return result;
    },
    [reloadRecurring, reloadTransactions]
  );

  const applyAllDueRecurring = useCallback(async () => {
    if (applyingDueRef.current) {
      return applyingDueRef.current;
    }

    const task = (async () => {
      const storage = await getRecurringStorage();
      // Read the latest persisted schedules instead of a render-time closure
      // so concurrently applied/paused/edited schedules cannot be applied twice.
      const latestRecurring = await storage.listRecurring();
      const due = findDueRecurringTransactions(latestRecurring, todayISO());
      let appliedCount = 0;
      for (const item of due) {
        await storage.applyRecurring(item.id, item.nextDueDate);
        appliedCount++;
      }
      hasLoaded.current = true;
      await Promise.all([reloadRecurring(), reloadTransactions()]);
      return appliedCount;
    })().finally(() => {
      applyingDueRef.current = null;
    });

    applyingDueRef.current = task;
    return task;
  }, [reloadRecurring, reloadTransactions]);

  const addGoal = useCallback(
    async (input: NewGoalInput) => {
      const storage = await getGoalStorage();
      const created = await storage.addGoal(input);
      hasLoaded.current = true;
      await reloadGoals();
      return created;
    },
    [reloadGoals]
  );

  const updateGoal = useCallback(
    async (id: number, input: Partial<NewGoalInput>) => {
      const storage = await getGoalStorage();
      const updated = await storage.updateGoal(id, input);
      hasLoaded.current = true;
      await reloadGoals();
      return updated;
    },
    [reloadGoals]
  );

  const deleteGoal = useCallback(
    async (id: number) => {
      const storage = await getGoalStorage();
      await storage.deleteGoal(id);
      hasLoaded.current = true;
      await reloadGoals();
    },
    [reloadGoals]
  );

  const contributeToGoal = useCallback(
    async (id: number, deltaMinor: number) => {
      const storage = await getGoalStorage();
      const updated = await storage.contributeToGoal(id, deltaMinor);
      hasLoaded.current = true;
      await reloadGoals();
      return updated;
    },
    [reloadGoals]
  );

  const saveBudget = useCallback(
    async (input: NewBudgetInput) => {
      const storage = await getBudgetStorage();
      const saved = await storage.saveBudget(input);
      hasLoaded.current = true;
      // Persist first. A failed refresh is a separate failure reported through
      // the context's error state; it must not look like a failed save.
      await reloadBudgets();
      return saved;
    },
    [reloadBudgets]
  );

  const deleteBudget = useCallback(
    async (id: number) => {
      const storage = await getBudgetStorage();
      await storage.deleteBudget(id);
      hasLoaded.current = true;
      await reloadBudgets();
    },
    [reloadBudgets]
  );

  const exportBackup = useCallback(async () => {
    const db = await getDatabaseInstance();
    return exportBackupData(db);
  }, []);

  const restoreBackup = useCallback(
    async (payload: unknown) => {
      const db = await getDatabaseInstance();
      const result = await restoreBackupData(db, payload);
      hasLoaded.current = true;
      await load(true);
      return result;
    },
    [load]
  );

  const recurringSlice = useMemo(
    () => ({ recurring, dueRecurring, applyAllDueRecurring }),
    [recurring, dueRecurring, applyAllDueRecurring]
  );

  const value = useMemo<TransactionsContextValue>(
    () => ({
      accounts, addAccount, updateAccount, deleteAccount, accountSummary,
      transactions,
      categories,
      activeCategories,
      budgets,
      recurring,
      dueRecurring,
      goals,
      status,
      error,
      refresh,
      addTransaction,
      updateTransaction,
      deleteTransaction,
      addCategory,
      renameCategory,
      archiveCategory,
      deleteCategory,
      addRecurring,
      updateRecurring,
      deleteRecurring,
      toggleRecurringActive,
      applyRecurring,
      applyAllDueRecurring,
      addGoal,
      updateGoal,
      deleteGoal,
      contributeToGoal,
      saveBudget,
      deleteBudget,
      exportBackup,
      restoreBackup,
    }),
    [
      accounts, addAccount, updateAccount, deleteAccount, accountSummary,
      transactions,
      categories,
      activeCategories,
      budgets,
      recurring,
      dueRecurring,
      goals,
      status,
      error,
      refresh,
      addTransaction,
      updateTransaction,
      deleteTransaction,
      addCategory,
      renameCategory,
      archiveCategory,
      deleteCategory,
      addRecurring,
      updateRecurring,
      deleteRecurring,
      toggleRecurringActive,
      applyRecurring,
      applyAllDueRecurring,
      addGoal,
      updateGoal,
      deleteGoal,
      contributeToGoal,
      saveBudget,
      deleteBudget,
      exportBackup,
      restoreBackup,
    ]
  );

  return (
    <TransactionsContext.Provider value={value}>
      <RecurringSliceContext.Provider value={recurringSlice}>
        {children}
      </RecurringSliceContext.Provider>
    </TransactionsContext.Provider>
  );
}

export function useRecurringSummary() {
  const context = useContext(RecurringSliceContext);
  if (!context) {
    throw new Error('useRecurringSummary must be used inside a TransactionsProvider.');
  }
  return context;
}

export function useTransactions(): TransactionsContextValue {
  const context = useContext(TransactionsContext);
  if (!context) {
    throw new Error('useTransactions must be used inside a TransactionsProvider.');
  }
  return context;
}
