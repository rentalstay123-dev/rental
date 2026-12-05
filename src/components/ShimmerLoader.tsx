import React, { useEffect, useState } from 'react';
import {
  Animated,
  Easing,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { Palette, Radius } from '../constants/theme';

interface ShimmerBlockProps {
  width?: number | `${number}%`;
  height: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * Animated shimmer skeleton block with a smooth horizontal highlight sweep.
 * Uses native-driver transforms so it stays 60fps across iOS, Android, and Web.
 */
export function ShimmerBlock({
  width = '100%',
  height,
  borderRadius = Radius.sm,
  style,
}: ShimmerBlockProps) {
  const [layoutWidth, setLayoutWidth] = useState(180);
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    progress.setValue(0);
    const loop = Animated.loop(
      Animated.timing(progress, {
        toValue: 1,
        duration: 1200,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
      })
    );
    loop.start();
    return () => {
      loop.stop();
    };
  }, [progress]);

  const translateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [-layoutWidth, layoutWidth],
  });

  const pulseOpacity = progress.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [0.76, 1, 0.76],
  });

  const highlightWidth = Math.max(48, Math.round(layoutWidth * 0.45));

  return (
    <Animated.View
      onLayout={(event) => {
        const nextW = event.nativeEvent.layout.width;
        if (nextW > 0 && Math.abs(nextW - layoutWidth) > 2) {
          setLayoutWidth(nextW);
        }
      }}
      style={[
        styles.blockBase,
        {
          width,
          height,
          borderRadius,
          opacity: pulseOpacity,
        },
        style,
      ]}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          styles.shimmerBeam,
          {
            width: highlightWidth,
            transform: [{ translateX }],
          },
        ]}
      />
    </Animated.View>
  );
}

/**
 * Coordinates a brief entry shimmer transition plus any active async/refresh loading state
 * so every page renders its shimmer skeleton cleanly on mount, initial fetch, and pull-to-refresh.
 */
export function useShimmerGate(externalLoading = false, transitionMs = 260): boolean {
  const [isEntering, setIsEntering] = useState(transitionMs > 0);

  useEffect(() => {
    if (transitionMs <= 0) return;
    const timer = setTimeout(() => {
      setIsEntering(false);
    }, transitionMs);
    return () => {
      clearTimeout(timer);
    };
  }, [transitionMs]);

  return Boolean(externalLoading || isEntering);
}

/**
 * Reusable card-shaped shimmer skeleton list for lists, tables, and loading panels.
 */
export function SkeletonList({
  count = 4,
  compact = false,
}: {
  count?: number;
  compact?: boolean;
}) {
  return (
    <View style={styles.listWrap}>
      {Array.from({ length: count }).map((_, idx) => (
        <View key={idx} style={[styles.cardShell, compact && styles.cardShellCompact]}>
          <View style={styles.rowBetween}>
            <ShimmerBlock width="58%" height={compact ? 12 : 14} borderRadius={6} />
            <ShimmerBlock width={58} height={compact ? 18 : 20} borderRadius={Radius.pill} />
          </View>
          <ShimmerBlock width="40%" height={10} borderRadius={5} />
          {!compact ? <ShimmerBlock width="78%" height={10} borderRadius={5} /> : null}
        </View>
      ))}
    </View>
  );
}

/** Inner Owner Dashboard skeleton body (usable inside ScrollView or full-screen wrapper). */
export function OwnerDashboardBodySkeleton({ showTitle = true }: { showTitle?: boolean }) {
  return (
    <>
      {showTitle ? (
        <ShimmerBlock width={170} height={24} borderRadius={8} style={styles.titleGap} />
      ) : null}

      <View style={styles.heroCard}>
        <View style={styles.rowBetween}>
          <View style={{ gap: 8, flex: 1 }}>
            <ShimmerBlock width={110} height={11} borderRadius={5} />
            <ShimmerBlock width={150} height={28} borderRadius={8} />
          </View>
          <ShimmerBlock width={72} height={24} borderRadius={Radius.pill} />
        </View>
        <View style={styles.heroSplitRow}>
          <View style={styles.heroSplitCol}>
            <ShimmerBlock width={76} height={10} borderRadius={4} />
            <ShimmerBlock width={96} height={16} borderRadius={6} />
          </View>
          <View style={styles.heroSplitCol}>
            <ShimmerBlock width={76} height={10} borderRadius={4} />
            <ShimmerBlock width={96} height={16} borderRadius={6} />
          </View>
        </View>
      </View>

      <View style={styles.kpiGrid}>
        {[0, 1, 2, 3].map((item) => (
          <View key={item} style={styles.kpiTile}>
            <View style={styles.rowBetween}>
              <ShimmerBlock width={28} height={28} borderRadius={Radius.sm} />
              <ShimmerBlock width={44} height={10} borderRadius={4} />
            </View>
            <ShimmerBlock width="62%" height={18} borderRadius={6} />
            <ShimmerBlock width="80%" height={11} borderRadius={5} />
          </View>
        ))}
      </View>

      <ShimmerBlock width={140} height={15} borderRadius={6} style={styles.sectionGap} />
      <SkeletonList count={3} />
    </>
  );
}

/**
 * Shimmer skeleton matching the Owner Dashboard layout during initial workspace load.
 */
export function OwnerDashboardSkeleton() {
  return (
    <View style={styles.dashboardWrap}>
      <View style={styles.dashboardInner}>
        <OwnerDashboardBodySkeleton />
      </View>
    </View>
  );
}

/** Inner Customer Resident Home skeleton body. */
export function CustomerDashboardBodySkeleton({ showGreeting = true }: { showGreeting?: boolean }) {
  return (
    <>
      {showGreeting ? (
        <View style={styles.greetingBlock}>
          <ShimmerBlock width={160} height={24} borderRadius={8} />
          <ShimmerBlock width={210} height={12} borderRadius={5} />
        </View>
      ) : null}

      <View style={styles.heroCard}>
        <View style={styles.rowBetween}>
          <ShimmerBlock width={120} height={13} borderRadius={6} />
          <ShimmerBlock width={66} height={22} borderRadius={Radius.pill} />
        </View>
        <ShimmerBlock width={165} height={30} borderRadius={8} />
        <View style={styles.rowBetween}>
          <ShimmerBlock width="46%" height={36} borderRadius={Radius.sm} />
          <ShimmerBlock width="46%" height={36} borderRadius={Radius.sm} />
        </View>
      </View>

      <View style={styles.kpiGrid}>
        {[0, 1, 2, 3].map((item) => (
          <View key={item} style={styles.kpiTile}>
            <ShimmerBlock width={32} height={32} borderRadius={Radius.pill} />
            <ShimmerBlock width="72%" height={13} borderRadius={6} />
            <ShimmerBlock width="54%" height={10} borderRadius={4} />
          </View>
        ))}
      </View>

      <ShimmerBlock width={150} height={15} borderRadius={6} style={styles.sectionGap} />
      <SkeletonList count={2} />
    </>
  );
}

/**
 * Shimmer skeleton matching the Customer Resident Portal home layout during initial load.
 */
export function CustomerDashboardSkeleton() {
  return (
    <View style={styles.dashboardWrap}>
      <View style={styles.dashboardInner}>
        <CustomerDashboardBodySkeleton />
      </View>
    </View>
  );
}

/**
 * Shimmer skeleton for list & management pages (Rooms, Rent, Deposits, Requests, Staff, Residents, Notices, Policy).
 */
export function ListPageSkeleton({
  showSummaryCard = false,
  showSearch = true,
  showChips = true,
  chipCount = 4,
  count = 4,
}: {
  showSummaryCard?: boolean;
  showSearch?: boolean;
  showChips?: boolean;
  chipCount?: number;
  count?: number;
}) {
  return (
    <View style={styles.pageSkeletonStack}>
      {showSearch ? <ShimmerBlock width="100%" height={42} borderRadius={Radius.md} /> : null}

      {showChips ? (
        <View style={styles.chipsRow}>
          {Array.from({ length: chipCount }).map((_, idx) => (
            <ShimmerBlock
              key={idx}
              width={idx === 0 ? 64 : 78}
              height={30}
              borderRadius={Radius.pill}
            />
          ))}
        </View>
      ) : null}

      {showSummaryCard ? (
        <View style={styles.summaryPairRow}>
          <View style={[styles.summaryPairCard]}>
            <ShimmerBlock width="55%" height={10} borderRadius={4} />
            <ShimmerBlock width="75%" height={20} borderRadius={6} />
            <ShimmerBlock width="45%" height={10} borderRadius={4} />
          </View>
          <View style={[styles.summaryPairCard]}>
            <ShimmerBlock width="55%" height={10} borderRadius={4} />
            <ShimmerBlock width="75%" height={20} borderRadius={6} />
            <ShimmerBlock width="45%" height={10} borderRadius={4} />
          </View>
        </View>
      ) : null}

      <SkeletonList count={count} />
    </View>
  );
}

/**
 * Shimmer skeleton for financial hero pages (Accounts & Customer Payments).
 */
export function FinanceHeroPageSkeleton({ count = 4 }: { count?: number }) {
  return (
    <View style={styles.pageSkeletonStack}>
      <View style={styles.chipsRow}>
        <ShimmerBlock width={94} height={30} borderRadius={Radius.pill} />
        <ShimmerBlock width={72} height={30} borderRadius={Radius.pill} />
      </View>

      <View style={styles.summaryPairRow}>
        <View style={styles.summaryPairCard}>
          <ShimmerBlock width={68} height={11} borderRadius={4} />
          <ShimmerBlock width={110} height={24} borderRadius={7} />
          <ShimmerBlock width={82} height={10} borderRadius={4} />
        </View>
        <View style={styles.summaryPairCard}>
          <ShimmerBlock width={68} height={11} borderRadius={4} />
          <ShimmerBlock width={110} height={24} borderRadius={7} />
          <ShimmerBlock width={82} height={10} borderRadius={4} />
        </View>
      </View>

      <ShimmerBlock width={120} height={15} borderRadius={6} style={{ marginTop: 4 }} />
      <SkeletonList count={count} />
    </View>
  );
}

/**
 * Shimmer skeleton for Reports page (period pills, profit hero card, bar chart card, and breakdown rows).
 */
export function ReportsPageSkeleton() {
  return (
    <View style={styles.pageSkeletonStack}>
      <View style={styles.chipsRow}>
        <ShimmerBlock width={74} height={30} borderRadius={Radius.pill} />
        <ShimmerBlock width={84} height={30} borderRadius={Radius.pill} />
        <ShimmerBlock width={76} height={30} borderRadius={Radius.pill} />
      </View>

      <View style={styles.heroCard}>
        <ShimmerBlock width={130} height={12} borderRadius={5} />
        <ShimmerBlock width={175} height={30} borderRadius={8} />
        <View style={styles.heroSplitRow}>
          <View style={styles.heroSplitCol}>
            <ShimmerBlock width={64} height={10} borderRadius={4} />
            <ShimmerBlock width={84} height={15} borderRadius={5} />
          </View>
          <View style={styles.heroSplitCol}>
            <ShimmerBlock width={64} height={10} borderRadius={4} />
            <ShimmerBlock width={84} height={15} borderRadius={5} />
          </View>
          <View style={styles.heroSplitCol}>
            <ShimmerBlock width={64} height={10} borderRadius={4} />
            <ShimmerBlock width={60} height={15} borderRadius={5} />
          </View>
        </View>
      </View>

      <View style={styles.cardShell}>
        <ShimmerBlock width={125} height={15} borderRadius={6} />
        <ShimmerBlock width={180} height={10} borderRadius={4} />
        <View style={styles.chartBarsSkeleton}>
          {[48, 72, 62, 88, 56].map((barH, idx) => (
            <View key={idx} style={styles.chartBarCol}>
              <View style={styles.chartBarPair}>
                <ShimmerBlock width={14} height={barH} borderRadius={4} />
                <ShimmerBlock width={14} height={Math.round(barH * 0.58)} borderRadius={4} />
              </View>
              <ShimmerBlock width={30} height={9} borderRadius={4} />
            </View>
          ))}
        </View>
      </View>

      <SkeletonList count={2} />
    </View>
  );
}

/**
 * Shimmer skeleton for Settings / Configuration pages.
 */
export function SettingsPageSkeleton() {
  return (
    <View style={styles.pageSkeletonStack}>
      {[0, 1, 2].map((section) => (
        <View key={section} style={styles.cardShell}>
          <ShimmerBlock width={145} height={15} borderRadius={6} />
          <View style={styles.settingRowSkeleton}>
            <ShimmerBlock width="62%" height={12} borderRadius={5} />
            <ShimmerBlock width={44} height={24} borderRadius={Radius.pill} />
          </View>
          <View style={styles.settingRowSkeleton}>
            <ShimmerBlock width="54%" height={12} borderRadius={5} />
            <ShimmerBlock width={44} height={24} borderRadius={Radius.pill} />
          </View>
          <View style={styles.settingRowSkeleton}>
            <ShimmerBlock width="70%" height={12} borderRadius={5} />
            <ShimmerBlock width={24} height={18} borderRadius={4} />
          </View>
        </View>
      ))}
    </View>
  );
}

/**
 * Shimmer skeleton for Profile / Account pages (Owner & Customer).
 */
export function ProfilePageSkeleton() {
  return (
    <View style={styles.pageSkeletonStack}>
      <View style={styles.profileHeroCard}>
        <ShimmerBlock width={58} height={58} borderRadius={Radius.pill} />
        <View style={{ flex: 1, gap: 8 }}>
          <ShimmerBlock width="60%" height={18} borderRadius={6} />
          <ShimmerBlock width="80%" height={12} borderRadius={5} />
        </View>
      </View>

      <View style={styles.cardShell}>
        <ShimmerBlock width={130} height={14} borderRadius={6} />
        {[0, 1, 2, 3].map((row) => (
          <View key={row} style={styles.settingRowSkeleton}>
            <View style={{ gap: 6, flex: 1 }}>
              <ShimmerBlock width={76} height={10} borderRadius={4} />
              <ShimmerBlock width="72%" height={13} borderRadius={5} />
            </View>
            <ShimmerBlock width={20} height={20} borderRadius={4} />
          </View>
        ))}
      </View>

      <SkeletonList count={2} compact />
    </View>
  );
}

/**
 * Shimmer skeleton for Room / Lease detail screens (Customer Room view & Tenant Detail).
 */
export function DetailCardPageSkeleton() {
  return (
    <View style={styles.pageSkeletonStack}>
      <View style={styles.heroCard}>
        <View style={styles.rowBetween}>
          <View style={{ gap: 8, flex: 1 }}>
            <ShimmerBlock width={130} height={22} borderRadius={7} />
            <ShimmerBlock width={180} height={12} borderRadius={5} />
          </View>
          <ShimmerBlock width={72} height={24} borderRadius={Radius.pill} />
        </View>
        <View style={styles.heroSplitRow}>
          <View style={styles.heroSplitCol}>
            <ShimmerBlock width={70} height={10} borderRadius={4} />
            <ShimmerBlock width={90} height={16} borderRadius={6} />
          </View>
          <View style={styles.heroSplitCol}>
            <ShimmerBlock width={70} height={10} borderRadius={4} />
            <ShimmerBlock width={90} height={16} borderRadius={6} />
          </View>
        </View>
      </View>

      <View style={styles.kpiGrid}>
        {[0, 1, 2, 3].map((item) => (
          <View key={item} style={styles.kpiTile}>
            <ShimmerBlock width={28} height={28} borderRadius={Radius.sm} />
            <ShimmerBlock width="68%" height={12} borderRadius={5} />
            <ShimmerBlock width="50%" height={10} borderRadius={4} />
          </View>
        ))}
      </View>

      <SkeletonList count={3} />
    </View>
  );
}

const styles = StyleSheet.create({
  blockBase: {
    backgroundColor: '#E6DCEFA8',
    overflow: 'hidden',
  },
  shimmerBeam: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(255, 255, 255, 0.72)',
  },
  listWrap: {
    gap: 10,
    paddingVertical: 4,
  },
  cardShell: {
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: 14,
    gap: 10,
  },
  cardShellCompact: {
    padding: 12,
    gap: 8,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  dashboardWrap: {
    flex: 1,
    paddingHorizontal: 18,
    paddingTop: 16,
  },
  dashboardInner: {
    width: '100%',
    maxWidth: 540,
    alignSelf: 'center',
  },
  titleGap: {
    marginBottom: 14,
  },
  greetingBlock: {
    gap: 8,
    marginBottom: 16,
  },
  heroCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: 18,
    gap: 16,
    marginBottom: 14,
  },
  heroSplitRow: {
    flexDirection: 'row',
    gap: 14,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: Palette.divider,
  },
  heroSplitCol: {
    flex: 1,
    gap: 6,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 18,
  },
  kpiTile: {
    width: '48%',
    flexGrow: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: 14,
    gap: 10,
  },
  sectionGap: {
    marginBottom: 10,
  },
  pageSkeletonStack: {
    gap: 12,
    paddingTop: 4,
  },
  chipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  summaryPairRow: {
    flexDirection: 'row',
    gap: 12,
  },
  summaryPairCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: 14,
    gap: 8,
  },
  chartBarsSkeleton: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingTop: 12,
    paddingHorizontal: 6,
    height: 122,
  },
  chartBarCol: {
    alignItems: 'center',
    gap: 8,
  },
  chartBarPair: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 4,
  },
  settingRowSkeleton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: Palette.divider,
  },
  profileHeroCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: 16,
  },
});
