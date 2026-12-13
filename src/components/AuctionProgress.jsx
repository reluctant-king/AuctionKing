import React, { useState } from "react";

function toCount(value) {
  const count = Number(value);
  return Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
}

export default function AuctionProgress({ sold = 0, unsold = 0, total = 0 }) {
  const [collapsed, setCollapsed] = useState(false);
  const totalCount = toCount(total);
  const soldCount = Math.min(totalCount, toCount(sold));
  const unsoldCount = Math.min(totalCount - soldCount, toCount(unsold));
  const completed = soldCount + unsoldCount;
  const remaining = Math.max(0, totalCount - completed);
  const soldWidth = totalCount ? (soldCount / totalCount) * 100 : 0;
  const unsoldWidth = totalCount ? (unsoldCount / totalCount) * 100 : 0;

  return (
    <section className="auction-progress" aria-label="Auction progress">
      <div className="auction-progress-header">
        <div className="auction-progress-title-row">
          <h2 className="auction-progress-title">Auction Progress</h2>
          <button
            className="auction-progress-toggle"
            type="button"
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(value => !value)}
          >
            {collapsed ? "Show" : "Hide"}
          </button>
        </div>
        <div className="auction-progress-summary">
          <strong>{completed} / {totalCount} completed</strong>
          <span>{remaining} remaining</span>
        </div>
      </div>

      {!collapsed && (
        <div className="auction-progress-details">
          <div
            className="auction-progress-track"
            role="img"
            aria-label={`Sold ${soldCount}, unsold ${unsoldCount}, ${remaining} remaining`}
          >
            <div className="auction-progress-sold" style={{ width: `${soldWidth}%` }} />
            <div className="auction-progress-unsold" style={{ width: `${unsoldWidth}%` }} />
          </div>
          <div className="auction-progress-legend">
            <span><i className="auction-progress-dot sold" /> Sold <strong>{soldCount}</strong></span>
            <span><i className="auction-progress-dot unsold" /> Unsold <strong>{unsoldCount}</strong></span>
          </div>
        </div>
      )}
    </section>
  );
}
