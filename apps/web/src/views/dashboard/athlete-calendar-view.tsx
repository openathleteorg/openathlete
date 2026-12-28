import { useGetMyEventsQuery } from '@/api/event';
import { Calendar } from '@/components/calendar/calendar';
import { AthleteDashboardHeader } from '@/components/dashboard/athlete-dashboard-header';
import { useIsMobile } from '@/hooks/use-mobile';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';

interface P {
  athleteId: number;
}

export function AthleteCalendarView({ athleteId }: P) {
  const isMobile = useIsMobile();
  const [displayedMonth, setDisplayedMonth] = useState(new Date());

  const { startDate, endDate } = useMemo(() => {
    const start = new Date(
      displayedMonth.getFullYear(),
      displayedMonth.getMonth() - 1,
      1,
    );
    const end = new Date(
      displayedMonth.getFullYear(),
      displayedMonth.getMonth() + 2,
      0,
    );
    end.setHours(23, 59, 59, 999);
    return { startDate: start, endDate: end };
  }, [displayedMonth]);

  const { data, refetch, isError, isFetching } = useGetMyEventsQuery(
    true,
    athleteId,
    startDate,
    endDate,
    {
      retry: false,
      calendarSummary: true,
    },
  );

  useEffect(() => {
    refetch();
  }, [athleteId, startDate, endDate, refetch]);

  const handleMonthChange = useCallback((month: Date) => {
    setDisplayedMonth(month);
  }, []);

  if (isError) {
    return <Navigate to="/404" />;
  }
  return (
    <div className="flex h-full w-full flex-col md:p-8">
      {/* The athlete's form and next races, as on their own calendar;
          a phone has them on the athlete's summary */}
      {!isMobile && <AthleteDashboardHeader athleteId={athleteId} asCoach />}
      <div className="min-h-0 flex-1">
        <Calendar
          events={data}
          athleteId={athleteId}
          onMonthChange={handleMonthChange}
          isLoading={isFetching}
        />
      </div>
    </div>
  );
}
