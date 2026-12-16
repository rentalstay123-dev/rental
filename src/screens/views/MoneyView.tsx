import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  Modal,
  TextInput,
  TouchableWithoutFeedback,
  RefreshControl,
  Image,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Palette, Typography } from '../../constants/theme';
import { useAppData } from '../../context/AppDataContext';
import {
  filterTransactionsByPeriod,
  formatRupeeAmount,
  formatShortDate,
  getTransactionAmount,
  MONTHS_FULL,
  MONTHS_SHORT,
  parseRupeeAmount,
  parseTransactionDateParts,
  sortTransactionsByDate,
  toIsoDate,
} from '../../utils/finance';
import PeriodicDetailsModal from '../../components/PeriodicDetailsModal';
import { KeyboardModalOverlay } from '../../components/KeyboardAwareShell';
import { FinanceHeroPageSkeleton, useShimmerGate } from '../../components/ShimmerLoader';

const ACCOUNTS_CARD_BG = require('../../../assets/accounts-card-bg.jpg');
const CALENDAR_WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function buildCalendarWeeks(year: number, monthIndex: number): (number | null)[][] {
  const firstDay = new Date(year, monthIndex, 1).getDay();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const weeks: (number | null)[][] = [];
  let row: (number | null)[] = [];
  for (let i = 0; i < firstDay; i++) row.push(null);
  for (let day = 1; day <= daysInMonth; day++) {
    row.push(day);
    if (row.length === 7) {
      weeks.push(row);
      row = [];
    }
  }
  if (row.length > 0) {
    while (row.length < 7) row.push(null);
    weeks.push(row);
  }
  return weeks;
}

interface EntryDatePickerFieldProps {
  dateLabel: string;
  dateIso: string;
  todayIso: string;
  isOpen: boolean;
  calYear: number;
  calMonth: number;
  weeks: (number | null)[][];
  onToggle: () => void;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onSelectIso: (iso: string) => void;
}

/** Shared Date field + inline month calendar dropdown used in Add Expense and Add Income modals. */
function EntryDatePickerField({
  dateLabel,
  dateIso,
  todayIso,
  isOpen,
  calYear,
  calMonth,
  weeks,
  onToggle,
  onPrevMonth,
  onNextMonth,
  onSelectIso,
}: EntryDatePickerFieldProps) {
  return (
    <>
      <Text style={styles.inputLabel}>Date</Text>
      <TouchableOpacity
        style={styles.modalDateSelectBox}
        activeOpacity={0.75}
        onPress={onToggle}
      >
        <View style={styles.pickerChipInner}>
          <Feather name="calendar" size={14} color={Palette.primary} />
          <Text style={styles.modalDateSelectText}>{dateLabel}</Text>
        </View>
        <Feather
          name={isOpen ? 'chevron-up' : 'chevron-down'}
          size={15}
          color={Palette.primary}
        />
      </TouchableOpacity>
      {isOpen ? (
        <View style={[styles.pickerDropdownBox, { marginTop: 8, marginBottom: 4 }]}>
          <View style={styles.calendarHeaderRow}>
            <TouchableOpacity
              style={styles.calendarNavBtn}
              onPress={onPrevMonth}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Feather name="chevron-left" size={16} color={Palette.primary} />
            </TouchableOpacity>
            <Text style={styles.calendarMonthTitle}>
              {MONTHS_FULL[calMonth]} {calYear}
            </Text>
            <TouchableOpacity
              style={styles.calendarNavBtn}
              onPress={onNextMonth}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Feather name="chevron-right" size={16} color={Palette.primary} />
            </TouchableOpacity>
          </View>
          <View style={styles.calendarWeekRow}>
            {CALENDAR_WEEKDAYS.map((dayLbl) => (
              <Text key={dayLbl} style={styles.calendarWeekDayText}>
                {dayLbl}
              </Text>
            ))}
          </View>
          {weeks.map((week, wIdx) => (
            <View key={`entry-w-${wIdx}`} style={styles.calendarGridRow}>
              {week.map((day, dIdx) => {
                if (day === null) {
                  return <View key={`entry-e-${wIdx}-${dIdx}`} style={styles.calendarDayCell} />;
                }
                const iso = toIsoDate(new Date(calYear, calMonth, day));
                const isSelected = dateIso === iso;
                const isToday = iso === todayIso;
                return (
                  <TouchableOpacity
                    key={iso}
                    style={[
                      styles.calendarDayCell,
                      isToday && !isSelected && styles.calendarDayCellToday,
                      isSelected && styles.calendarDayCellSelected,
                    ]}
                    onPress={() => onSelectIso(iso)}
                  >
                    <Text
                      style={[
                        styles.calendarDayText,
                        isToday && !isSelected && styles.calendarDayTextToday,
                        isSelected && styles.calendarDayTextSelected,
                      ]}
                    >
                      {day}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ))}
        </View>
      ) : null}
    </>
  );
}

interface MoneyViewProps {
  onBack?: () => void;
}

export default function MoneyView({ onBack }: MoneyViewProps) {
  const { transactions, addTransaction, removeTransaction, isInitialLoading, refreshWorkspace } = useAppData();

  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = React.useCallback(async () => {
    setRefreshing(true);
    try {
      await refreshWorkspace();
    } finally {
      setRefreshing(false);
    }
  }, [refreshWorkspace]);
  const showSkeleton = useShimmerGate(isInitialLoading || refreshing);

  const [scope, setScope] = useState<'This Month' | 'All'>('This Month');
  const [selectedYear, setSelectedYear] = useState<number | 'All'>('All');
  const [selectedDateIso, setSelectedDateIso] = useState<string | null>(null);
  const [isYearPickerOpen, setIsYearPickerOpen] = useState(false);
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [calendarYear, setCalendarYear] = useState<number>(() => new Date().getFullYear());
  const [calendarMonth, setCalendarMonth] = useState<number>(() => new Date().getMonth());
  const [sectionTab, setSectionTab] = useState<'All' | 'Income' | 'Expenses'>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAllIncome, setShowAllIncome] = useState(false);
  const [showAllExpenses, setShowAllExpenses] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [isPeriodicModalOpen, setIsPeriodicModalOpen] = useState(false);

  const [isAddIncomeVisible, setIsAddIncomeVisible] = useState(false);
  const [incomeAmount, setIncomeAmount] = useState('');
  const [incomeCategory, setIncomeCategory] = useState('');
  const [incomeDescription, setIncomeDescription] = useState('');

  const [isAddExpenseVisible, setIsAddExpenseVisible] = useState(false);
  const [expenseTitle, setExpenseTitle] = useState('');
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseSubtitle, setExpenseSubtitle] = useState('');

  const [entryDateIso, setEntryDateIso] = useState<string>(() => toIsoDate(new Date()));
  const [isEntryCalendarOpen, setIsEntryCalendarOpen] = useState(false);
  const [entryCalYear, setEntryCalYear] = useState<number>(() => new Date().getFullYear());
  const [entryCalMonth, setEntryCalMonth] = useState<number>(() => new Date().getMonth());
  const isSavingEntryRef = React.useRef(false);

  const todayIso = toIsoDate(new Date());
  const now = React.useMemo(() => {
    const [y, m, d] = todayIso.split('-').map(Number);
    return new Date(y, m - 1, d, 12, 0, 0);
  }, [todayIso]);
  const currMonthLabel = MONTHS_FULL[now.getMonth()];

  const availableYears = React.useMemo(() => {
    const yearSet = new Set<number>([now.getFullYear(), now.getFullYear() - 1]);
    if (typeof selectedYear === 'number') {
      yearSet.add(selectedYear);
    }
    transactions.forEach((tx) => {
      const y = parseInt(parseTransactionDateParts(tx).dateIso.slice(0, 4), 10);
      if (!Number.isNaN(y) && y > 2000) yearSet.add(y);
    });
    return Array.from(yearSet).sort((a, b) => b - a);
  }, [transactions, now, selectedYear]);

  const calendarWeeks = React.useMemo(
    () => buildCalendarWeeks(calendarYear, calendarMonth),
    [calendarYear, calendarMonth]
  );

  const entryCalendarWeeks = React.useMemo(
    () => buildCalendarWeeks(entryCalYear, entryCalMonth),
    [entryCalYear, entryCalMonth]
  );

  const selectedDateLabel = React.useMemo(() => {
    if (!selectedDateIso) return null;
    const match = selectedDateIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return selectedDateIso;
    const y = parseInt(match[1], 10);
    const mIdx = parseInt(match[2], 10) - 1;
    const d = parseInt(match[3], 10);
    return `${String(d).padStart(2, '0')} ${MONTHS_SHORT[mIdx] || match[2]} ${y}`;
  }, [selectedDateIso]);

  const entryDateObj = React.useMemo(() => {
    const match = entryDateIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return now;
    return new Date(parseInt(match[1], 10), parseInt(match[2], 10) - 1, parseInt(match[3], 10), 12, 0, 0);
  }, [entryDateIso, now]);
  const entryDateLabel = formatShortDate(entryDateObj);

  const periodSubtitle = selectedDateLabel
    ? selectedDateLabel
    : selectedYear !== 'All'
      ? `Year ${selectedYear}`
      : scope === 'This Month'
        ? currMonthLabel
        : 'All recorded';

  const visibleTransactions = React.useMemo(
    () =>
      filterTransactionsByPeriod(transactions, {
        scope,
        selectedYear,
        selectedDateIso,
        now,
      }),
    [transactions, scope, selectedYear, selectedDateIso, now]
  );

  // Totals always reflect ALL transactions in the selected period (never affected by tab/search/collapse)
  const incomeList = visibleTransactions.filter(
    (tx) => (tx.kind || '').toLowerCase() === 'income'
  );
  const expensesList = visibleTransactions.filter(
    (tx) => (tx.kind || '').toLowerCase() === 'expense'
  );

  const totalIncome = incomeList.reduce((acc, item) => acc + getTransactionAmount(item), 0);
  const totalExpenses = expensesList.reduce((acc, item) => acc + getTransactionAmount(item), 0);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filterAndSort = (list: typeof visibleTransactions) => {
    const filtered = normalizedQuery
      ? list.filter((tx) => {
          const title = (tx.title || '').toLowerCase();
          const subtitle = (tx.subtitle || '').toLowerCase();
          const dateStr = (tx.date || '').toLowerCase();
          const amtStr = String(getTransactionAmount(tx));
          return (
            title.includes(normalizedQuery) ||
            subtitle.includes(normalizedQuery) ||
            dateStr.includes(normalizedQuery) ||
            amtStr.includes(normalizedQuery)
          );
        })
      : list;
    return sortTransactionsByDate(filtered, 'desc');
  };

  const PREVIEW_LIMIT = 5;
  const displayedIncomeAll = filterAndSort(incomeList);
  const displayedExpensesAll = filterAndSort(expensesList);
  const displayedIncome =
    showAllIncome || normalizedQuery ? displayedIncomeAll : displayedIncomeAll.slice(0, PREVIEW_LIMIT);
  const displayedExpenses =
    showAllExpenses || normalizedQuery
      ? displayedExpensesAll
      : displayedExpensesAll.slice(0, PREVIEW_LIMIT);

  const initEntryModalDate = () => {
    const baseIso = selectedDateIso || todayIso;
    const match = baseIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const y = match ? parseInt(match[1], 10) : now.getFullYear();
    const m = match ? parseInt(match[2], 10) - 1 : now.getMonth();
    setEntryDateIso(baseIso);
    setEntryCalYear(y);
    setEntryCalMonth(m);
    setIsEntryCalendarOpen(false);
    isSavingEntryRef.current = false;
  };

  const alignFilterAfterSave = (savedDate: Date, title: string, subtitle: string) => {
    const savedIso = toIsoDate(savedDate);
    const savedYear = savedDate.getFullYear();
    const savedMonthPrefix = `${savedYear}-${String(savedDate.getMonth() + 1).padStart(2, '0')}`;
    const currMonthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    if (selectedDateIso && selectedDateIso !== savedIso) {
      setSelectedDateIso(savedIso);
      setSelectedYear(savedYear);
      setScope('All');
    } else if (selectedYear !== 'All' && selectedYear !== savedYear) {
      setSelectedYear(savedYear);
      setScope('All');
    } else if (selectedYear === 'All' && !selectedDateIso && scope === 'This Month' && savedMonthPrefix !== currMonthPrefix) {
      setSelectedYear(savedYear);
      setScope('All');
    }

    if (normalizedQuery) {
      const hay = `${title} ${subtitle} ${formatShortDate(savedDate)}`.toLowerCase();
      if (!hay.includes(normalizedQuery)) {
        setSearchQuery('');
      }
    }
  };

  const handleSaveIncome = async () => {
    if (isSavingEntryRef.current) return;
    const num = parseRupeeAmount(incomeAmount);
    if (num <= 0 || !incomeCategory.trim()) {
      setModalError('Please enter a valid income amount and category.');
      return;
    }
    isSavingEntryRef.current = true;

    const title = incomeCategory.trim();
    const subtitle = incomeDescription.trim() || 'Additional income';
    const savedDate = entryDateObj;

    setModalError(null);
    setIncomeAmount('');
    setIncomeCategory('');
    setIncomeDescription('');
    setIsEntryCalendarOpen(false);
    setIsAddIncomeVisible(false);
    alignFilterAfterSave(savedDate, title, subtitle);

    try {
      await addTransaction({
        kind: 'income',
        title,
        subtitle,
        numericAmount: num,
        dateObj: savedDate,
      });
    } finally {
      isSavingEntryRef.current = false;
    }
  };

  const handleSaveExpense = async () => {
    if (isSavingEntryRef.current) return;
    const num = parseRupeeAmount(expenseAmount);
    if (!expenseTitle.trim() || num <= 0) {
      setModalError('Please enter an expense title and valid amount.');
      return;
    }
    isSavingEntryRef.current = true;

    const title = expenseTitle.trim();
    const subtitle = expenseSubtitle.trim() || 'General property expense';
    const savedDate = entryDateObj;

    setModalError(null);
    setExpenseTitle('');
    setExpenseAmount('');
    setExpenseSubtitle('');
    setIsEntryCalendarOpen(false);
    setIsAddExpenseVisible(false);
    alignFilterAfterSave(savedDate, title, subtitle);

    try {
      await addTransaction({
        kind: 'expense',
        title,
        subtitle,
        numericAmount: num,
        dateObj: savedDate,
      });
    } finally {
      isSavingEntryRef.current = false;
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        style={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={Palette.accentText}
            colors={[Palette.accentText]}
          />
        }
      >
        <View style={styles.contentWrapper}>
          {/* Top Header */}
          <View style={styles.headerRow}>
            <TouchableOpacity
              style={styles.backButtonCircle}
              onPress={onBack}
              activeOpacity={0.7}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="button"
              accessibilityLabel="Back to Home"
            >
              <Feather name="chevron-left" size={Typography.iconSize.header} color={Palette.primary} />
            </TouchableOpacity>
            <Text style={styles.headerTitle}>Accounts</Text>
          </View>

          {showSkeleton ? (
            <FinanceHeroPageSkeleton count={4} />
          ) : (
            <>
          {/* Periodic Details Action Row - between Accounts and This Month */}
          <View style={styles.periodicActionRow}>
            <TouchableOpacity
              style={styles.periodicDetailsBtn}
              onPress={() => setIsPeriodicModalOpen(true)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Periodic Details"
            >
              <Text style={styles.periodicDetailsBtnText}>Periodic Details</Text>
            </TouchableOpacity>
          </View>

          {/* All, Year & Date Filter Pills (Default view: This Month) */}
          <View style={styles.scopePillRow}>
            {(() => {
              const allActive = scope === 'All' && selectedYear === 'All' && !selectedDateIso;
              return (
                <TouchableOpacity
                  style={[styles.scopeChip, allActive && styles.scopeChipActive]}
                  onPress={() => {
                    setScope(allActive ? 'This Month' : 'All');
                    setSelectedYear('All');
                    setSelectedDateIso(null);
                    setIsYearPickerOpen(false);
                    setIsDatePickerOpen(false);
                  }}
                  activeOpacity={0.75}
                >
                  <Text style={[styles.scopeChipText, allActive && styles.scopeChipTextActive]}>
                    All
                  </Text>
                </TouchableOpacity>
              );
            })()}

            {/* Year Selector */}
            <TouchableOpacity
              style={[styles.scopeChip, selectedYear !== 'All' && !selectedDateIso && styles.scopeChipActive]}
              onPress={() => {
                setIsYearPickerOpen((prev) => !prev);
                setIsDatePickerOpen(false);
              }}
              activeOpacity={0.75}
            >
              <View style={styles.pickerChipInner}>
                <Text
                  style={[
                    styles.scopeChipText,
                    selectedYear !== 'All' && !selectedDateIso && styles.scopeChipTextActive,
                  ]}
                >
                  {selectedYear === 'All' ? 'Year' : String(selectedYear)}
                </Text>
                <Feather
                  name={isYearPickerOpen ? 'chevron-up' : 'chevron-down'}
                  size={13}
                  color={selectedYear !== 'All' && !selectedDateIso ? Palette.onPrimary : Palette.textSecondary}
                />
              </View>
            </TouchableOpacity>

            {/* Date Selector */}
            <TouchableOpacity
              style={[styles.scopeChip, selectedDateIso !== null && styles.scopeChipActive]}
              onPress={() => {
                setIsYearPickerOpen(false);
                setIsDatePickerOpen((prev) => {
                  const opening = !prev;
                  if (opening) {
                    if (selectedDateIso) {
                      const match = selectedDateIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
                      if (match) {
                        setCalendarYear(parseInt(match[1], 10));
                        setCalendarMonth(parseInt(match[2], 10) - 1);
                      }
                    } else if (typeof selectedYear === 'number') {
                      setCalendarYear(selectedYear);
                      setCalendarMonth(
                        selectedYear === now.getFullYear() ? now.getMonth() : 0
                      );
                    } else {
                      setCalendarYear(now.getFullYear());
                      setCalendarMonth(now.getMonth());
                    }
                  }
                  return opening;
                });
              }}
              activeOpacity={0.75}
            >
              <View style={styles.pickerChipInner}>
                <Feather
                  name="calendar"
                  size={13}
                  color={selectedDateIso !== null ? Palette.onPrimary : Palette.textSecondary}
                />
                <Text
                  style={[
                    styles.scopeChipText,
                    selectedDateIso !== null && styles.scopeChipTextActive,
                  ]}
                >
                  {selectedDateLabel ?? 'Date'}
                </Text>
              </View>
            </TouchableOpacity>
          </View>

          {isYearPickerOpen ? (
            <View style={styles.pickerDropdownBox}>
              <Text style={styles.pickerDropdownLabel}>Select Year</Text>
              <View style={styles.yearChipsWrap}>
                <TouchableOpacity
                  style={[styles.yearChip, selectedYear === 'All' && !selectedDateIso && styles.yearChipActive]}
                  onPress={() => {
                    setSelectedYear('All');
                    setSelectedDateIso(null);
                    setScope('All');
                    setIsYearPickerOpen(false);
                  }}
                >
                  <Text
                    style={[
                      styles.yearChipText,
                      selectedYear === 'All' && !selectedDateIso && styles.yearChipTextActive,
                    ]}
                  >
                    All Years
                  </Text>
                </TouchableOpacity>
                {availableYears.map((yr) => {
                  const isActive = selectedYear === yr && !selectedDateIso;
                  return (
                    <TouchableOpacity
                      key={yr}
                      style={[styles.yearChip, isActive && styles.yearChipActive]}
                      onPress={() => {
                        setSelectedYear(yr);
                        setSelectedDateIso(null);
                        setScope('All');
                        setCalendarYear(yr);
                        setIsYearPickerOpen(false);
                      }}
                    >
                      <Text style={[styles.yearChipText, isActive && styles.yearChipTextActive]}>
                        {yr}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          ) : null}

          {isDatePickerOpen ? (
            <View style={styles.pickerDropdownBox}>
              <View style={styles.calendarHeaderRow}>
                <TouchableOpacity
                  style={styles.calendarNavBtn}
                  onPress={() => {
                    if (calendarMonth === 0) {
                      setCalendarMonth(11);
                      setCalendarYear((y) => y - 1);
                    } else {
                      setCalendarMonth((m) => m - 1);
                    }
                  }}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Feather name="chevron-left" size={16} color={Palette.primary} />
                </TouchableOpacity>
                <Text style={styles.calendarMonthTitle}>
                  {MONTHS_FULL[calendarMonth]} {calendarYear}
                </Text>
                <TouchableOpacity
                  style={styles.calendarNavBtn}
                  onPress={() => {
                    if (calendarMonth === 11) {
                      setCalendarMonth(0);
                      setCalendarYear((y) => y + 1);
                    } else {
                      setCalendarMonth((m) => m + 1);
                    }
                  }}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Feather name="chevron-right" size={16} color={Palette.primary} />
                </TouchableOpacity>
              </View>

              <View style={styles.calendarWeekRow}>
                {CALENDAR_WEEKDAYS.map((dayLbl) => (
                  <Text key={dayLbl} style={styles.calendarWeekDayText}>
                    {dayLbl}
                  </Text>
                ))}
              </View>

              {calendarWeeks.map((week, wIdx) => (
                <View key={`cal-w-${wIdx}`} style={styles.calendarGridRow}>
                  {week.map((day, dIdx) => {
                    if (day === null) {
                      return <View key={`cal-e-${wIdx}-${dIdx}`} style={styles.calendarDayCell} />;
                    }
                    const iso = toIsoDate(new Date(calendarYear, calendarMonth, day));
                    const isSelected = selectedDateIso === iso;
                    const isToday = iso === toIsoDate(now);
                    return (
                      <TouchableOpacity
                        key={iso}
                        style={[
                          styles.calendarDayCell,
                          isToday && !isSelected && styles.calendarDayCellToday,
                          isSelected && styles.calendarDayCellSelected,
                        ]}
                        onPress={() => {
                          setSelectedDateIso(iso);
                          setSelectedYear(calendarYear);
                          setScope('All');
                          setIsDatePickerOpen(false);
                        }}
                      >
                        <Text
                          style={[
                            styles.calendarDayText,
                            isToday && !isSelected && styles.calendarDayTextToday,
                            isSelected && styles.calendarDayTextSelected,
                          ]}
                        >
                          {day}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ))}

              <View style={styles.calendarFooterRow}>
                <TouchableOpacity
                  style={styles.calendarFooterBtn}
                  onPress={() => {
                    setSelectedDateIso(null);
                    setIsDatePickerOpen(false);
                  }}
                >
                  <Text style={styles.calendarFooterBtnText}>All Dates</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.calendarFooterBtn, styles.calendarTodayBtn]}
                  onPress={() => {
                    const todayIso = toIsoDate(now);
                    setCalendarYear(now.getFullYear());
                    setCalendarMonth(now.getMonth());
                    setSelectedDateIso(todayIso);
                    setSelectedYear(now.getFullYear());
                    setScope('All');
                    setIsDatePickerOpen(false);
                  }}
                >
                  <Text style={styles.calendarTodayBtnText}>Today</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}

          {/* 2 Top Summary Cards: Income and Expenses */}
          <View style={styles.summaryRow}>
            {/* Income Card */}
            <View style={styles.summaryCard}>
              <Image
                source={ACCOUNTS_CARD_BG}
                resizeMode="cover"
                style={styles.summaryCardBgImage}
              />
              <View style={styles.summaryCardContent}>
                <Text style={styles.summaryLabel}>Income</Text>
                <Text style={styles.summaryValue}>{formatRupeeAmount(totalIncome)}</Text>
                <Text style={styles.summarySub}>{periodSubtitle}</Text>
                <View style={styles.caramelIndicator} />
              </View>
            </View>

            {/* Expenses Card */}
            <View style={styles.summaryCard}>
              <Image
                source={ACCOUNTS_CARD_BG}
                resizeMode="cover"
                style={styles.summaryCardBgImage}
              />
              <View style={styles.summaryCardContent}>
                <Text style={styles.summaryLabel}>Expenses</Text>
                <Text style={[styles.summaryValue, { color: Palette.text }]}>
                  {formatRupeeAmount(totalExpenses)}
                </Text>
                <Text style={styles.summarySub}>{periodSubtitle}</Text>
                <View style={[styles.caramelIndicator, { backgroundColor: Palette.primary }]} />
              </View>
            </View>
          </View>

          {/* Section Filter Tabs + Search + Date Sort Controls */}
          <View style={styles.controlsBlock}>
            <View style={styles.tabFilterRow}>
              {(
                [
                  { key: 'All', label: 'All' },
                  { key: 'Income', label: `Income (${incomeList.length})` },
                  { key: 'Expenses', label: `Expenses (${expensesList.length})` },
                ] as const
              ).map((tab) => {
                const active = sectionTab === tab.key;
                return (
                  <TouchableOpacity
                    key={tab.key}
                    style={[styles.sectionTabChip, active && styles.sectionTabChipActive]}
                    onPress={() => setSectionTab(tab.key)}
                    activeOpacity={0.75}
                  >
                    <Text
                      style={[
                        styles.sectionTabChipText,
                        active && styles.sectionTabChipTextActive,
                      ]}
                    >
                      {tab.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.searchBarBox}>
              <Feather name="search" size={Typography.iconSize.sm} color={Palette.primary} />
              <TextInput
                style={styles.searchInput}
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search income, expenses, date, or amount..."
                placeholderTextColor={Palette.textMuted}
                accessibilityLabel="Search accounts entries"
              />
              {searchQuery.length > 0 ? (
                <TouchableOpacity
                  onPress={() => setSearchQuery('')}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Feather name="x" size={Typography.iconSize.sm} color={Palette.textSecondary} />
                </TouchableOpacity>
              ) : null}
            </View>
          </View>

          {/* Section: Income with Add button */}
          {sectionTab !== 'Expenses' ? (
            <>
              <View style={[styles.sectionHeaderRow, { marginTop: 0 }]}>
                <Text style={styles.sectionHeading}>Income </Text>
                <TouchableOpacity
                  style={styles.addButton}
                  activeOpacity={0.8}
                  onPress={() => {
                    setModalError(null);
                    initEntryModalDate();
                    setIsAddIncomeVisible(true);
                  }}
                >
                  <Text style={styles.addButtonText}>Add</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.cardContainer}>
                {displayedIncome.length === 0 ? (
                  <View style={styles.emptyRow}>
                    <Text style={styles.emptyText}>
                      {normalizedQuery
                        ? 'No matching income entries.'
                        : 'No income entries for this period.'}
                    </Text>
                  </View>
                ) : (
                  <>
                    {displayedIncome.map((inc, index) => {
                      const isLast =
                        index === displayedIncome.length - 1 &&
                        (normalizedQuery.length > 0 || displayedIncomeAll.length <= PREVIEW_LIMIT);
                      return (
                        <View key={inc.id}>
                          <View style={styles.itemRow}>
                            <View style={styles.itemLeft}>
                              <Text style={styles.itemTitle}>{inc.title || 'Income'}</Text>
                              <Text style={styles.itemSubtitle}>
                                {inc.subtitle ? `${inc.subtitle} · ` : ''}
                                {inc.date || parseTransactionDateParts(inc).dateIso}
                              </Text>
                            </View>
                            <View style={styles.itemRight}>
                              <Text style={styles.itemAmount}>
                                {inc.amount || formatRupeeAmount(getTransactionAmount(inc))}
                              </Text>
                              <TouchableOpacity
                                onPress={() => void removeTransaction(inc.id)}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                style={styles.deleteBtn}
                              >
                                <Feather name="trash-2" size={14} color={Palette.textMuted} />
                              </TouchableOpacity>
                            </View>
                          </View>
                          {!isLast && <View style={styles.divider} />}
                        </View>
                      );
                    })}
                    {!normalizedQuery && displayedIncomeAll.length > PREVIEW_LIMIT ? (
                      <TouchableOpacity
                        style={styles.showAllToggleBtn}
                        onPress={() => setShowAllIncome((prev) => !prev)}
                        activeOpacity={0.75}
                      >
                        <Text style={styles.showAllToggleText}>
                          {showAllIncome
                            ? 'Show Less'
                            : `Show All (${displayedIncomeAll.length})`}
                        </Text>
                        <Feather
                          name={showAllIncome ? 'chevron-up' : 'chevron-down'}
                          size={14}
                          color={Palette.accentText}
                        />
                      </TouchableOpacity>
                    ) : null}
                  </>
                )}
              </View>
            </>
          ) : null}

          {/* Section: Expenses with Add button */}
          {sectionTab !== 'Income' ? (
            <>
              <View style={[styles.sectionHeaderRow, sectionTab === 'Expenses' && { marginTop: 0 }]}>
                <Text style={styles.sectionHeading}>Expenses </Text>
                <TouchableOpacity
                  style={styles.addButton}
                  activeOpacity={0.8}
                  onPress={() => {
                    setModalError(null);
                    initEntryModalDate();
                    setIsAddExpenseVisible(true);
                  }}
                >
                  <Text style={styles.addButtonText}>Add</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.cardContainer}>
                {displayedExpenses.length === 0 ? (
                  <View style={styles.emptyRow}>
                    <Text style={styles.emptyText}>
                      {normalizedQuery
                        ? 'No matching expense entries.'
                        : 'No expense entries for this period.'}
                    </Text>
                  </View>
                ) : (
                  <>
                    {displayedExpenses.map((exp, index) => {
                      const isLast =
                        index === displayedExpenses.length - 1 &&
                        (normalizedQuery.length > 0 || displayedExpensesAll.length <= PREVIEW_LIMIT);
                      return (
                        <View key={exp.id}>
                          <View style={styles.itemRow}>
                            <View style={styles.itemLeft}>
                              <Text style={styles.itemTitle}>{exp.title || 'Expense'}</Text>
                              <Text style={styles.itemSubtitle}>
                                {exp.subtitle ? `${exp.subtitle} · ` : ''}
                                {exp.date || parseTransactionDateParts(exp).dateIso}
                              </Text>
                            </View>
                            <View style={styles.itemRight}>
                              <Text style={styles.itemAmount}>
                                {exp.amount || formatRupeeAmount(getTransactionAmount(exp))}
                              </Text>
                              <TouchableOpacity
                                onPress={() => void removeTransaction(exp.id)}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                style={styles.deleteBtn}
                              >
                                <Feather name="trash-2" size={14} color={Palette.textMuted} />
                              </TouchableOpacity>
                            </View>
                          </View>
                          {!isLast && <View style={styles.divider} />}
                        </View>
                      );
                    })}
                    {!normalizedQuery && displayedExpensesAll.length > PREVIEW_LIMIT ? (
                      <TouchableOpacity
                        style={styles.showAllToggleBtn}
                        onPress={() => setShowAllExpenses((prev) => !prev)}
                        activeOpacity={0.75}
                      >
                        <Text style={styles.showAllToggleText}>
                          {showAllExpenses
                            ? 'Show Less'
                            : `Show All (${displayedExpensesAll.length})`}
                        </Text>
                        <Feather
                          name={showAllExpenses ? 'chevron-up' : 'chevron-down'}
                          size={14}
                          color={Palette.accentText}
                        />
                      </TouchableOpacity>
                    ) : null}
                  </>
                )}
              </View>
            </>
          ) : null}
            </>
          )}
        </View>
      </ScrollView>

      {/* Add Expense Modal */}
      <Modal
        visible={isAddExpenseVisible}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setIsAddExpenseVisible(false)}
      >
        <KeyboardModalOverlay style={styles.modalOverlay}>
          {(cardMaxHeightStyle) => (
            <>
              <TouchableWithoutFeedback onPress={() => setIsAddExpenseVisible(false)}>
                <View style={styles.modalBackdrop} />
              </TouchableWithoutFeedback>

              <View style={[styles.modalContent, cardMaxHeightStyle]}>
                <View style={styles.modalHeader}>
                  <Text style={styles.modalTitle}>Record Expense</Text>
                  <TouchableOpacity onPress={() => setIsAddExpenseVisible(false)}>
                    <Feather name="x" size={20} color={Palette.textSecondary} />
                  </TouchableOpacity>
                </View>

                <ScrollView
                  showsVerticalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  nestedScrollEnabled
                >
                  {modalError ? (
                    <View style={styles.modalErrorBanner}>
                      <Text style={styles.modalErrorText}>{modalError}</Text>
                    </View>
                  ) : null}

                  <Text style={styles.inputLabel}>Expense Title / Category</Text>
                  <TextInput
                    style={styles.inputField}
                    placeholder="e.g. Electrical maintenance"
                    placeholderTextColor={Palette.textMuted}
                    value={expenseTitle}
                    onChangeText={(txt) => {
                      setExpenseTitle(txt);
                      if (modalError) setModalError(null);
                    }}
                  />

                  <Text style={styles.inputLabel}>Amount (₹)</Text>
                  <TextInput
                    style={styles.inputField}
                    placeholder="e.g. 3500"
                    placeholderTextColor={Palette.textMuted}
                    keyboardType="numeric"
                    value={expenseAmount}
                    onChangeText={(txt) => {
                      setExpenseAmount(txt);
                      if (modalError) setModalError(null);
                    }}
                  />

                  <Text style={styles.inputLabel}>Description / Notes</Text>
                  <TextInput
                    style={styles.inputField}
                    placeholder="e.g. Common corridor wiring repair"
                    placeholderTextColor={Palette.textMuted}
                    value={expenseSubtitle}
                    onChangeText={setExpenseSubtitle}
                  />

                  <EntryDatePickerField
                    dateLabel={entryDateLabel}
                    dateIso={entryDateIso}
                    todayIso={todayIso}
                    isOpen={isEntryCalendarOpen}
                    calYear={entryCalYear}
                    calMonth={entryCalMonth}
                    weeks={entryCalendarWeeks}
                    onToggle={() => setIsEntryCalendarOpen((prev) => !prev)}
                    onPrevMonth={() => {
                      if (entryCalMonth === 0) {
                        setEntryCalMonth(11);
                        setEntryCalYear((y) => y - 1);
                      } else {
                        setEntryCalMonth((m) => m - 1);
                      }
                    }}
                    onNextMonth={() => {
                      if (entryCalMonth === 11) {
                        setEntryCalMonth(0);
                        setEntryCalYear((y) => y + 1);
                      } else {
                        setEntryCalMonth((m) => m + 1);
                      }
                    }}
                    onSelectIso={(iso) => {
                      setEntryDateIso(iso);
                      setIsEntryCalendarOpen(false);
                    }}
                  />

                  <TouchableOpacity
                    style={styles.saveExpenseBtn}
                    onPress={handleSaveExpense}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.saveExpenseBtnText}>Save Expense</Text>
                  </TouchableOpacity>
                </ScrollView>
              </View>
            </>
          )}
        </KeyboardModalOverlay>
      </Modal>

      {/* Add Income Modal */}
      <Modal
        visible={isAddIncomeVisible}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setIsAddIncomeVisible(false)}
      >
        <KeyboardModalOverlay style={styles.modalOverlay}>
          {(cardMaxHeightStyle) => (
            <>
              <TouchableWithoutFeedback onPress={() => setIsAddIncomeVisible(false)}>
                <View style={styles.modalBackdrop} />
              </TouchableWithoutFeedback>

              <View style={[styles.modalContent, cardMaxHeightStyle]}>
                <View style={styles.modalHeader}>
                  <Text style={styles.modalTitle}>Record Income</Text>
                  <TouchableOpacity onPress={() => setIsAddIncomeVisible(false)}>
                    <Feather name="x" size={20} color={Palette.textSecondary} />
                  </TouchableOpacity>
                </View>

                <ScrollView
                  showsVerticalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  nestedScrollEnabled
                >
                  {modalError ? (
                    <View style={styles.modalErrorBanner}>
                      <Text style={styles.modalErrorText}>{modalError}</Text>
                    </View>
                  ) : null}

                  <Text style={styles.inputLabel}>Amount (₹)</Text>
                  <TextInput
                    style={styles.inputField}
                    placeholder="e.g. 5000"
                    placeholderTextColor={Palette.textMuted}
                    keyboardType="numeric"
                    value={incomeAmount}
                    onChangeText={(txt) => {
                      setIncomeAmount(txt);
                      if (modalError) setModalError(null);
                    }}
                  />

                  <Text style={styles.inputLabel}>Category</Text>
                  <TextInput
                    style={styles.inputField}
                    placeholder="e.g. Parking, Deposit, Maintenance"
                    placeholderTextColor={Palette.textMuted}
                    value={incomeCategory}
                    onChangeText={(txt) => {
                      setIncomeCategory(txt);
                      if (modalError) setModalError(null);
                    }}
                  />

                  <Text style={styles.inputLabel}>Description</Text>
                  <TextInput
                    style={styles.inputField}
                    placeholder="e.g. Covered car parking for Room 201"
                    placeholderTextColor={Palette.textMuted}
                    value={incomeDescription}
                    onChangeText={setIncomeDescription}
                  />

                  <EntryDatePickerField
                    dateLabel={entryDateLabel}
                    dateIso={entryDateIso}
                    todayIso={todayIso}
                    isOpen={isEntryCalendarOpen}
                    calYear={entryCalYear}
                    calMonth={entryCalMonth}
                    weeks={entryCalendarWeeks}
                    onToggle={() => setIsEntryCalendarOpen((prev) => !prev)}
                    onPrevMonth={() => {
                      if (entryCalMonth === 0) {
                        setEntryCalMonth(11);
                        setEntryCalYear((y) => y - 1);
                      } else {
                        setEntryCalMonth((m) => m - 1);
                      }
                    }}
                    onNextMonth={() => {
                      if (entryCalMonth === 11) {
                        setEntryCalMonth(0);
                        setEntryCalYear((y) => y + 1);
                      } else {
                        setEntryCalMonth((m) => m + 1);
                      }
                    }}
                    onSelectIso={(iso) => {
                      setEntryDateIso(iso);
                      setIsEntryCalendarOpen(false);
                    }}
                  />

                  <TouchableOpacity
                    style={styles.saveExpenseBtn}
                    onPress={handleSaveIncome}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.saveExpenseBtnText}>Save Income</Text>
                  </TouchableOpacity>
                </ScrollView>
              </View>
            </>
          )}
        </KeyboardModalOverlay>
      </Modal>

      {/* Rental Periodic Details Modal */}
      <PeriodicDetailsModal
        visible={isPeriodicModalOpen}
        onClose={() => setIsPeriodicModalOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 24,
    backgroundColor: Palette.background,
  },
  contentWrapper: {
    width: '100%',
    maxWidth: 540,
    alignSelf: 'center',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  periodicActionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginBottom: 12,
  },
  periodicDetailsBtn: {
    backgroundColor: Palette.primary,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 5,
  },
  periodicDetailsBtnText: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '700',
    color: Palette.onPrimary,
  },
  backButtonCircle: {
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
    padding: 4,
  },
  headerTitle: {
    fontSize: Typography.fontSize.xxl,
    fontWeight: '800',
    color: Palette.text,
    letterSpacing: -0.3,
  },
  scopePillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  scopeChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 5,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  pickerChipInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  pickerDropdownBox: {
    backgroundColor: Palette.surface,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: 12,
    marginBottom: 14,
  },
  pickerDropdownLabel: {
    fontSize: Typography.fontSize.caption,
    fontWeight: '700',
    color: Palette.textSecondary,
    marginBottom: 8,
  },
  yearChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  yearChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.background,
  },
  yearChipActive: {
    backgroundColor: Palette.primary,
    borderColor: Palette.primary,
  },
  yearChipText: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '600',
    color: Palette.text,
  },
  yearChipTextActive: {
    color: Palette.onPrimary,
  },
  calendarHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  calendarNavBtn: {
    padding: 6,
    borderRadius: 5,
    backgroundColor: Palette.iconBg,
  },
  calendarMonthTitle: {
    fontSize: Typography.fontSize.base,
    fontWeight: '700',
    color: Palette.text,
  },
  calendarWeekRow: {
    flexDirection: 'row',
    marginBottom: 4,
  },
  calendarWeekDayText: {
    flex: 1,
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '700',
    color: Palette.textSecondary,
  },
  calendarGridRow: {
    flexDirection: 'row',
    marginBottom: 4,
  },
  calendarDayCell: {
    flex: 1,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 5,
  },
  calendarDayCellToday: {
    borderWidth: 1,
    borderColor: Palette.primary,
  },
  calendarDayCellSelected: {
    backgroundColor: Palette.primary,
  },
  calendarDayText: {
    fontSize: Typography.fontSize.sm,
    color: Palette.text,
    fontWeight: '600',
  },
  calendarDayTextToday: {
    color: Palette.primary,
    fontWeight: '700',
  },
  calendarDayTextSelected: {
    color: Palette.onPrimary,
    fontWeight: '700',
  },
  calendarFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
    gap: 8,
  },
  calendarFooterBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  calendarFooterBtnText: {
    fontSize: Typography.fontSize.caption,
    fontWeight: '600',
    color: Palette.textSecondary,
  },
  calendarTodayBtn: {
    backgroundColor: Palette.iconBg,
    borderColor: Palette.border,
  },
  calendarTodayBtnText: {
    fontSize: Typography.fontSize.caption,
    fontWeight: '700',
    color: Palette.accentText,
  },
  scopeChipActive: {
    backgroundColor: Palette.primary,
    borderColor: Palette.primary,
  },
  scopeChipText: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '600',
    color: Palette.textSecondary,
  },
  scopeChipTextActive: {
    color: Palette.onPrimary,
  },
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Palette.tint,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 5,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
    gap: 10,
  },
  noticeBannerText: {
    flex: 1,
    fontSize: Typography.fontSize.caption,
    color: Palette.text,
    fontWeight: '600',
  },
  noticeDismissText: {
    fontSize: Typography.fontSize.caption,
    color: Palette.primary,
    fontWeight: '700',
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  summaryCard: {
    width: '48.5%',
    backgroundColor: Palette.surface,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Palette.border,
    overflow: 'hidden',
    position: 'relative',
  },
  summaryCardBgImage: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    height: '100%',
  },
  summaryCardContent: {
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  summaryLabel: {
    fontSize: 11,
    color: Palette.textSecondary,
    fontWeight: '600',
    marginBottom: 3,
  },
  summaryValue: {
    fontSize: Typography.fontSize.lg,
    fontWeight: '800',
    color: Palette.accentText,
    marginBottom: 2,
    lineHeight: 22,
  },
  summarySub: {
    fontSize: Typography.fontSize.caption,
    color: Palette.textSecondary,
    lineHeight: 12,
  },
  caramelIndicator: {
    height: 2.5,
    backgroundColor: Palette.primary,
    borderRadius: 2,
    marginTop: 6,
    width: '35%',
  },
  controlsBlock: {
    marginBottom: 16,
    gap: 10,
  },
  tabFilterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  sectionTabChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 5,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  sectionTabChipActive: {
    backgroundColor: Palette.primary,
    borderColor: Palette.primary,
  },
  sectionTabChipText: {
    fontSize: Typography.fontSize.caption,
    fontWeight: '600',
    color: Palette.textSecondary,
  },
  sectionTabChipTextActive: {
    color: Palette.onPrimary,
  },
  searchBarBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Palette.surface,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: Palette.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: Typography.fontSize.sm,
    color: Palette.text,
    padding: 0,
  },
  showAllToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
  },
  showAllToggleText: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '700',
    color: Palette.accentText,
  },
  sectionHeading: {
    fontSize: Typography.fontSize.lg,
    fontWeight: '800',
    color: Palette.text,
    letterSpacing: -0.2,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 22,
    marginBottom: 12,
  },
  addButton: {
    backgroundColor: Palette.primary,
    paddingHorizontal: 20,
    paddingVertical: 8,
    borderRadius: 5,
  },
  addButtonText: {
    color: Palette.onPrimary,
    fontWeight: '700',
    fontSize: Typography.fontSize.sm,
  },
  cardContainer: {
    backgroundColor: Palette.surface,
    borderRadius: 5,
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  emptyRow: {
    paddingVertical: 18,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: Typography.fontSize.sm,
    color: Palette.textSecondary,
  },
  itemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 14,
    gap: 10,
  },
  itemLeft: {
    flex: 1,
  },
  itemRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  deleteBtn: {
    padding: 4,
  },
  itemTitle: {
    fontSize: Typography.fontSize.base,
    fontWeight: '700',
    color: Palette.text,
    marginBottom: 3,
  },
  itemSubtitle: {
    fontSize: Typography.fontSize.sm,
    color: Palette.textSecondary,
  },
  itemAmount: {
    fontSize: Typography.fontSize.md,
    fontWeight: '800',
    color: Palette.text,
  },
  divider: {
    height: 1,
    backgroundColor: Palette.divider,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  modalBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: Palette.backdrop,
  },
  modalContent: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: Palette.surface,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: Palette.border,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 18,
  },
  modalTitle: {
    fontSize: Typography.fontSize.lg,
    fontWeight: '700',
    color: Palette.text,
  },
  modalErrorBanner: {
    backgroundColor: Palette.status.overdue.bg,
    borderRadius: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 10,
  },
  modalErrorText: {
    color: Palette.status.overdue.text,
    fontSize: Typography.fontSize.caption,
    fontWeight: '600',
  },
  inputLabel: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '600',
    color: Palette.text,
    marginBottom: 6,
    marginTop: 10,
  },
  inputField: {
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 5,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: Typography.fontSize.base,
    color: Palette.text,
  },
  modalDateSelectBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 5,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  modalDateSelectText: {
    fontSize: Typography.fontSize.base,
    fontWeight: '600',
    color: Palette.text,
  },
  saveExpenseBtn: {
    backgroundColor: Palette.primary,
    borderRadius: 5,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 18,
  },
  saveExpenseBtnText: {
    color: Palette.onPrimary,
    fontSize: Typography.fontSize.md,
    fontWeight: '700',
  },
  confirmOverlay: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  confirmCard: {
    width: '100%',
    maxWidth: 400,
    alignSelf: 'center',
    backgroundColor: Palette.surface,
    borderRadius: 5,
    padding: 20,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  confirmTitle: {
    fontSize: Typography.fontSize.md,
    fontWeight: '700',
    color: Palette.text,
    marginBottom: 8,
  },
  confirmMessage: {
    fontSize: Typography.fontSize.base,
    color: Palette.textSecondary,
    marginBottom: 18,
    lineHeight: 20,
  },
  confirmRow: {
    flexDirection: 'row',
    gap: 10,
  },
  confirmCancelBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 5,
    paddingVertical: 11,
    alignItems: 'center',
  },
  confirmCancelText: {
    fontSize: Typography.fontSize.base,
    fontWeight: '600',
    color: Palette.text,
  },
  confirmDeleteBtn: {
    flex: 1,
    backgroundColor: Palette.status.overdue.text,
    borderRadius: 5,
    paddingVertical: 11,
    alignItems: 'center',
  },
  confirmDeleteText: {
    fontSize: Typography.fontSize.base,
    fontWeight: '700',
    color: Palette.onPrimary,
  },
});
