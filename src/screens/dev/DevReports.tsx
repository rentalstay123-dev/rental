import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Rect, Text as SvgText } from 'react-native-svg';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Palette, Radius, Typography } from '../../constants/theme';
import { fetchTenantOwnerWorkspaces } from '../../services/devPortalService';
import type { RoomItem, TransactionItem } from '../../types/appData';
import { buildDynamicReports, deriveRoomRentList } from '../../utils/finance';
import {
  buildOccupancyStats,
  buildRentalIncomeHtmlReport,
  buildRentalIncomePdfBytes,
  buildReportRoomRows,
} from '../../utils/rentalReportPdf';
import { useDevPortal } from './DevPortalContext';
import { DevButton, DevCard, DevPageHeader, DevToastBanner } from './DevUiPrimitives';
import { ReportsPageSkeleton, useShimmerGate } from '../../components/ShimmerLoader';

type RangePreset = 'All' | '30d' | '90d' | 'YTD';

export default function DevReports() {
  const { activeTenant, session, goBack } = useDevPortal();
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [transactions, setTransactions] = useState<TransactionItem[]>([]);
  const [range, setRange] = useState<RangePreset>('All');
  const [exporting, setExporting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const showSkeleton = useShimmerGate(loading);

  const tenantId = activeTenant?.id ?? session.tenantId;

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const wss = await fetchTenantOwnerWorkspaces(tenantId).catch(() => []);
      const allRooms: RoomItem[] = [];
      const allTx: TransactionItem[] = [];
      for (const ws of wss) {
        if (Array.isArray(ws.rooms)) allRooms.push(...ws.rooms);
        if (Array.isArray(ws.transactions)) allTx.push(...ws.transactions);
      }
      setRooms(allRooms);
      setTransactions(allTx);
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(t);
  }, [loadData]);

  const filteredTx = useMemo(() => {
    const now = new Date();
    if (range === 'All') return transactions;
    const cutoff = new Date(now);
    if (range === '30d') cutoff.setDate(now.getDate() - 30);
    else if (range === '90d') cutoff.setDate(now.getDate() - 90);
    else cutoff.setMonth(0, 1);
    const iso = cutoff.toISOString().slice(0, 10);
    return transactions.filter((t) => t.dateIso >= iso);
  }, [transactions, range]);

  const rentList = useMemo(() => deriveRoomRentList(rooms, {}), [rooms]);
  const monthlyReports = useMemo(
    () => buildDynamicReports('Monthly', filteredTx, rooms, rentList),
    [filteredTx, rooms, rentList]
  );
  const occupancy = useMemo(() => buildOccupancyStats(rooms), [rooms]);

  const expenseBreakdown = useMemo(() => {
    const groups: Record<string, number> = {};
    for (const tx of filteredTx) {
      if (tx.kind === 'expense') {
        const key = tx.subtitle || 'Other';
        groups[key] = (groups[key] ?? 0) + tx.numericAmount;
      }
    }
    return Object.entries(groups).sort((a, b) => b[1] - a[1]);
  }, [filteredTx]);

  const maxBar = Math.max(
    1,
    ...monthlyReports.map((m) => Math.max(m.chartIncomeK, m.chartExpenseK))
  );

  const handleExportPdf = async () => {
    setExporting(true);
    try {
      const activePeriod = monthlyReports[monthlyReports.length - 1];
      const roomRows = buildReportRoomRows(rooms, rentList, activePeriod.roomIncome);
      if (Platform.OS === 'web') {
        const bytes = buildRentalIncomePdfBytes('Monthly', activePeriod, roomRows, occupancy);
        const env = globalThis as unknown as {
          Blob?: new (p: Uint8Array[], o: { type: string }) => unknown;
          URL?: { createObjectURL: (b: unknown) => string; revokeObjectURL: (u: string) => void };
          document?: {
            createElement: (t: string) => { href: string; download: string; click: () => void; remove: () => void };
            body?: { appendChild: (n: unknown) => void };
          };
        };
        if (env.Blob && env.URL && env.document?.body) {
          const blob = new env.Blob([bytes], { type: 'application/pdf' });
          const url = env.URL.createObjectURL(blob);
          const a = env.document.createElement('a');
          a.href = url;
          a.download = `Rentit_Dev_Report_${activePeriod.id}.pdf`;
          env.document.body.appendChild(a);
          a.click();
          a.remove();
          env.URL.revokeObjectURL(url);
        }
        setToast({ msg: 'PDF report downloaded.', type: 'success' });
        return;
      }
      const html = buildRentalIncomeHtmlReport('Monthly', activePeriod, roomRows, occupancy);
      const { uri } = await Print.printToFileAsync({ html });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf' });
      }
      setToast({ msg: 'PDF report exported.', type: 'success' });
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'PDF export failed', type: 'error' });
    } finally {
      setExporting(false);
    }
  };

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content}>
      <DevPageHeader
        title="Financial & Occupancy Reports"
        subtitle={activeTenant ? activeTenant.name : 'All Properties'}
        onBack={goBack}
        rightAction={
          <DevButton
            label="PDF"
            small
            icon="file-text"
            loading={exporting}
            onPress={() => void handleExportPdf()}
          />
        }
      />
      <DevToastBanner message={toast?.msg ?? null} type={toast?.type} onDismiss={() => setToast(null)} />

      {showSkeleton ? (
        <ReportsPageSkeleton />
      ) : (
        <>
      <View style={styles.chipRow}>
        {(['All', '30d', '90d', 'YTD'] as RangePreset[]).map((r) => (
          <TouchableOpacity
            key={r}
            style={[styles.chip, range === r && styles.chipActive]}
            onPress={() => setRange(r)}
          >
            <Text style={[styles.chipText, range === r && styles.chipTextActive]}>{r}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <DevCard>
        <Text style={styles.cardTitle}>Monthly Income vs Expense (₹k)</Text>
        <Svg width="100%" height={170} viewBox="0 0 320 170">
          {monthlyReports.map((m, idx) => {
            const xBase = 24 + idx * 74;
            const incH = Math.max(6, (m.chartIncomeK / maxBar) * 110);
            const expH = Math.max(6, (m.chartExpenseK / maxBar) * 110);
            return (
              <React.Fragment key={m.id}>
                <Rect
                  x={xBase}
                  y={130 - incH}
                  width={20}
                  height={incH}
                  rx={4}
                  fill={Palette.primary}
                />
                <Rect
                  x={xBase + 24}
                  y={130 - expH}
                  width={20}
                  height={expH}
                  rx={4}
                  fill={Palette.secondary}
                />
                <SvgText
                  x={xBase + 22}
                  y={152}
                  fontSize={11}
                  fill={Palette.textMuted}
                  textAnchor="middle"
                >
                  {m.shortLabel}
                </SvgText>
              </React.Fragment>
            );
          })}
        </Svg>
        <Text style={styles.legend}>Purple = Income · Lavender = Expense</Text>
      </DevCard>

      <DevCard>
        <Text style={styles.cardTitle}>Occupancy Trend</Text>
        <Text style={styles.metricLine}>
          Occupied: {occupancy.occupiedRooms} / {occupancy.totalRooms} ({occupancy.occupiedPct}%)
        </Text>
        <View style={styles.barTrack}>
          <View
            style={[
              styles.barFill,
              { width: `${Math.min(100, Number(occupancy.occupiedPct) || 0)}%` },
            ]}
          />
        </View>
      </DevCard>

      <DevCard>
        <Text style={styles.cardTitle}>Expense Breakdown</Text>
        {expenseBreakdown.length === 0 ? (
          <Text style={styles.legend}>No expenses recorded in this date range.</Text>
        ) : (
          expenseBreakdown.map(([cat, amt]) => (
            <View key={cat} style={styles.expRow}>
              <Text style={styles.expCat}>{cat}</Text>
              <Text style={styles.expAmt}>₹{amt.toLocaleString('en-IN')}</Text>
            </View>
          ))
        )}
      </DevCard>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 14, paddingBottom: 32 },
  chipRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.surface,
  },
  chipActive: { backgroundColor: Palette.primary, borderColor: Palette.primary },
  chipText: { fontSize: Typography.fontSize.xs, fontWeight: '700', color: Palette.text },
  chipTextActive: { color: Palette.onPrimary },
  cardTitle: { fontSize: Typography.fontSize.md, fontWeight: '800', color: Palette.text, marginBottom: 10 },
  legend: { fontSize: Typography.fontSize.xs, color: Palette.textMuted, marginTop: 4 },
  metricLine: { fontSize: Typography.fontSize.base, fontWeight: '700', color: Palette.primary, marginBottom: 8 },
  barTrack: {
    height: 10,
    backgroundColor: Palette.border,
    borderRadius: Radius.pill,
    overflow: 'hidden',
  },
  barFill: { height: '100%', backgroundColor: Palette.primary },
  expRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: Palette.divider,
  },
  expCat: { fontSize: Typography.fontSize.sm, color: Palette.text },
  expAmt: { fontSize: Typography.fontSize.sm, fontWeight: '700', color: Palette.text },
});
