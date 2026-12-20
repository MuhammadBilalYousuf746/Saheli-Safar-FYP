import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { useAdminListApi } from "../../../shared/services/admin-list.service";
import { useAuth } from "../../../features/auth/context/AuthContext";
import { EmptyState, ErrorState, LoadingState } from "../../../shared/components/States";
import { formatDate } from "../../../shared/utils/format";
import AdminGreeting from "../../../shared/components/AdminGreeting";
import StatusBadge from "../../../shared/components/StatusBadge";
import { formatClock, formatTripDate } from "../../transport/services/transport.service";

const MetricsCard = ({ label, metrics }) => (
  <section className="overview-metrics" aria-label={label}>
    <div className="overview-primary-metrics">
      {metrics.slice(0, 3).map(({ label: metricLabel, value, to }) => (
        <Link key={metricLabel} to={to} className="overview-primary-metric">
          <span className="overview-metric-label">{metricLabel}</span>
          <span className="overview-metric-value">{value}</span>
        </Link>
      ))}
    </div>
    <div className="overview-status-metrics">
      {metrics.slice(3).map(({ label: metricLabel, value, tone = "neutral", to }) => (
        <Link key={metricLabel} to={to} className="overview-status-metric">
          <span className={`overview-status-dot tone-${tone}`} aria-hidden="true" />
          <span>{metricLabel}</span><strong>{value}</strong>
        </Link>
      ))}
    </div>
  </section>
);

const OverviewPage = () => {
  const { request } = useAuth();
  const api = useAdminListApi(request);

  const [stats, setStats] = useState(null);
  const [recentPending, setRecentPending] = useState([]);
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState("");
  const requestSequence = useRef(0);

  const load = useCallback(async () => {
    const sequence = ++requestSequence.current;
    setError("");
    setStats(null);

    try {
      const data = await api.getOverview();
      if (sequence !== requestSequence.current) return;
      setStats(data.stats);
      setRecentPending(data.recentPending);
      setOverview(data);
    } catch (err) {
      if (sequence === requestSequence.current) setError(err.message);
    }
  }, [api]);

  useEffect(() => {
    load();
    return () => { requestSequence.current += 1; };
  }, [load]);

  const metrics = stats && [
    {
      label: "Passengers",
      value: stats.passengers,
      to: "/users?role=passenger",
    },
    {
      label: "Drivers",
      value: stats.drivers,
      to: "/users?role=driver",
    },
    {
      label: "Pending verifications",
      value: stats.pending + (stats.passengerPending ?? 0),
      to: stats.pending > 0 || !stats.passengerPending
        ? "/drivers?verificationStatus=pending"
        : "/passenger-verifications",
    },
    {
      label: "Driver applications pending",
      value: stats.pending,
      tone: "warning",
      to: "/drivers?verificationStatus=pending",
    },
    {
      label: "Passenger IDs pending",
      value: stats.passengerPending ?? 0,
      tone: "warning",
      to: "/passenger-verifications",
    },
    {
      label: "Approved drivers",
      value: stats.approved,
      tone: "success",
      to: "/drivers?verificationStatus=approved",
    },
    {
      label: "Rejected drivers",
      value: stats.rejected,
      tone: "error",
      to: "/drivers?verificationStatus=rejected",
    },
    {
      label: "Suspended accounts",
      value: stats.suspended,
      tone: "error",
      to: "/users?status=suspended",
    },
    {
      label: "Vehicles",
      value: stats.vehicles,
      to: "/vehicles",
    },
  ];

  const transport = overview?.transport;
  const today = overview?.today;
  const todayTrips = (status) => `/trips?fromDate=${today}&toDate=${today}${status ? `&status=${status}` : ""}`;
  const transportMetrics = transport && [
    {
      label: "Active routes",
      value: transport.activeRoutes,
      to: "/routes?status=active",
    },
    {
      label: "Trips today",
      value: transport.tripsToday.total,
      to: todayTrips(),
    },
    {
      label: "Upcoming bookings",
      value: transport.upcomingBookings,
      to: "/bookings?status=confirmed",
    },
    { label: "Scheduled", value: transport.tripsToday.scheduled, tone: "info", to: todayTrips("scheduled") },
    { label: "Boarding", value: transport.tripsToday.boarding, tone: "warning", to: todayTrips("boarding") },
    { label: "In progress", value: transport.tripsToday["in-progress"], tone: "brand", to: todayTrips("in-progress") },
    { label: "Completed", value: transport.tripsToday.completed, tone: "success", to: todayTrips("completed") },
    { label: "Cancelled trips", value: transport.tripsToday.cancelled, tone: "error", to: todayTrips("cancelled") },
    { label: "Bookings cancelled today", value: transport.cancelledBookingsToday, tone: "error", to: "/bookings?status=cancelled" },
  ];
  const upcomingTrips = overview?.upcomingTrips || [];

  return (
    <div className="page overview-page">
      <header className="page-header">
        <div className="overview-heading">
          <h1><AdminGreeting /></h1>
          <p className="muted">An overview of passengers, drivers, and today's transport operations.</p>
        </div>
      </header>

      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !stats ? (
        <LoadingState label="Loading dashboard…" />
      ) : (
        <>
          <MetricsCard label="People and verification statistics" metrics={metrics} />

          <section className="overview-queue" aria-labelledby="overview-queue-title">
            <div className="overview-queue-header">
              <div>
                <h2 id="overview-queue-title">Drivers awaiting verification</h2>
                <p>Review pending applications before drivers can get on the road.</p>
              </div>
              <Link to="/drivers?verificationStatus=pending" className="link">View all</Link>
            </div>
            {recentPending.length === 0 ? (
              <div className="overview-queue-empty">
                <EmptyState title="All caught up" message="No driver applications are awaiting verification." />
              </div>
            ) : (
              <table className="overview-queue-table">
                <thead><tr>
                  <th scope="col">Driver</th>
                  <th scope="col">Application date</th>
                  <th scope="col">Verification status</th>
                  <th scope="col"><span className="overview-action-label">Action</span></th>
                </tr></thead>
                <tbody>
                  {recentPending.map((driver) => (
                    <tr key={driver.id}>
                      <th scope="row">{driver.fullName}</th>
                      <td data-label="Application date">{formatDate(driver.submittedAt)}</td>
                      <td data-label="Verification status"><span className="overview-pending-status">Pending</span></td>
                      <td className="overview-queue-action">
                        <Link to={`/drivers/${driver.id}`} className="link" aria-label={`View application for ${driver.fullName}`}>
                          View application <span aria-hidden="true">&rarr;</span>
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {transportMetrics && (
            <>
              <div className="overview-section-heading">
                <h2>Today's operations</h2>
                <p>{formatTripDate(today)} · Asia/Karachi</p>
              </div>
              <MetricsCard label="Today's transport statistics" metrics={transportMetrics} />

              <section className="overview-queue" aria-labelledby="overview-trips-title">
                <div className="overview-queue-header">
                  <div>
                    <h2 id="overview-trips-title">Upcoming trips</h2>
                    <p>The next departures and how full they are.</p>
                  </div>
                  <Link to="/trips" className="link">View all</Link>
                </div>
                {upcomingTrips.length === 0 ? (
                  <div className="overview-queue-empty">
                    <EmptyState title="No upcoming trips" message="Generate trips from a route's schedules to see them here." />
                  </div>
                ) : (
                  <table className="overview-queue-table overview-trips-table">
                    <thead><tr>
                      <th scope="col">Route</th>
                      <th scope="col">Departure</th>
                      <th scope="col">Status</th>
                      <th scope="col">Seats booked</th>
                      <th scope="col"><span className="overview-action-label">Action</span></th>
                    </tr></thead>
                    <tbody>
                      {upcomingTrips.map((trip) => (
                        <tr key={trip.id}>
                          <th scope="row">
                            {trip.routeName}
                            {!trip.isAssigned && <span className="overview-unassigned">No driver assigned</span>}
                          </th>
                          <td data-label="Departure">{formatTripDate(trip.tripDate)} · {formatClock(trip.departureTime)}</td>
                          <td data-label="Status"><StatusBadge value={trip.tripStatus} /></td>
                          <td data-label="Seats booked" className="overview-seats">{trip.bookedSeats}/{trip.totalSeats}</td>
                          <td className="overview-queue-action">
                            <Link to={`/trips/${trip.id}`} className="link" aria-label={`Manage trip on ${trip.routeName}`}>
                              Manage <span aria-hidden="true">&rarr;</span>
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
};

export default OverviewPage;
