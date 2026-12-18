import React from "react"
import { Search, SlidersHorizontal } from "lucide-react"

export type CategoryFilter = "All" | "Companies" | "Sectors" | "Earnings" | "Valuation" | "Questions"
export type SortOption = "recently_active" | "newest" | "most_discussed"

interface ForumSearchFilterProps {
  searchQuery: string
  setSearchQuery: (query: string) => void
  activeCategory: CategoryFilter
  setActiveCategory: (cat: CategoryFilter) => void
  activeSort: SortOption
  setActiveSort: (sort: SortOption) => void
  accentColor?: string
}

const CATEGORIES: CategoryFilter[] = ["All", "Companies", "Sectors", "Earnings", "Valuation", "Questions"]

export function ForumSearchFilter({
  searchQuery,
  setSearchQuery,
  activeCategory,
  setActiveCategory,
  activeSort,
  setActiveSort,
  accentColor = "var(--gold, #f5b800)",
}: ForumSearchFilterProps) {
  return (
    <div style={{ marginBottom: "24px", display: "flex", flexDirection: "column", gap: "16px" }}>
      {/* Search Input Bar & Sort Dropdown */}
      <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
        <div style={{ position: "relative", flex: 1, minWidth: "260px" }}>
          <Search
            style={{
              position: "absolute",
              left: "14px",
              top: "50%",
              transform: "translateY(-50%)",
              width: "16px",
              height: "16px",
              color: "var(--forum-text-subtle)",
            }}
          />
          <input
            type="text"
            placeholder="Search companies, discussions, sectors..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{
              width: "100%",
              padding: "11px 16px 11px 42px",
              borderRadius: "8px",
              background: "var(--forum-input-bg)",
              border: "1px solid var(--forum-border-strong)",
              color: "var(--forum-text)",
              fontSize: "13.5px",
              outline: "none",
              boxShadow: "var(--forum-shadow)",
              transition: "border-color 0.15s ease",
            }}
            className="forum-input focus:border-gold-500/60"
          />
        </div>

        {/* Sort Select */}
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <SlidersHorizontal style={{ width: "14px", height: "14px", color: "var(--forum-text-subtle)" }} />
          <select
            value={activeSort}
            onChange={(e) => setActiveSort(e.target.value as SortOption)}
            style={{
              padding: "10px 14px",
              borderRadius: "8px",
              background: "var(--forum-input-bg)",
              border: "1px solid var(--forum-border-strong)",
              color: "var(--forum-text)",
              fontSize: "13px",
              outline: "none",
              boxShadow: "var(--forum-shadow)",
              cursor: "pointer",
            }}
          >
            <option value="recently_active" style={{ background: "var(--forum-option-bg)", color: "var(--forum-text)" }}>Recently Active</option>
            <option value="newest" style={{ background: "var(--forum-option-bg)", color: "var(--forum-text)" }}>Newest First</option>
            <option value="most_discussed" style={{ background: "var(--forum-option-bg)", color: "var(--forum-text)" }}>Most Discussed</option>
          </select>
        </div>
      </div>

      {/* Category Pills Bar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "8px",
          overflowX: "auto",
          paddingBottom: "4px",
          scrollbarWidth: "none",
        }}
      >
        {CATEGORIES.map((cat) => {
          const isActive = activeCategory === cat
          return (
            <button
              key={cat}
              onClick={() => setActiveCategory(cat)}
              style={{
                padding: "6px 14px",
                borderRadius: "6px",
                fontSize: "12.5px",
                fontWeight: isActive ? 700 : 500,
                background: isActive ? `color-mix(in srgb, ${accentColor} 14%, transparent)` : "var(--forum-surface)",
                color: isActive ? accentColor : "var(--forum-pill-text)",
                border: isActive ? `1px solid color-mix(in srgb, ${accentColor} 40%, transparent)` : "1px solid var(--forum-border)",
                cursor: "pointer",
                whiteSpace: "nowrap",
                transition: "all 0.15s ease",
              }}
              className={isActive ? "" : "forum-pill-btn"}
            >
              {cat}
            </button>
          )
        })}
      </div>
    </div>
  )
}
