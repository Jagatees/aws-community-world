import { useRef, useEffect, useState, useCallback } from 'react';
import CountryDropdown from './CountryDropdown';
import RegionDropdown from './RegionDropdown';
import TagFilter from './TagFilter';
import { CaretLeftIcon, CaretRightIcon, MagnifyingGlassIcon, XIcon } from '@phosphor-icons/react';
import { COMMUNITY_TABS, EVENT_TABS } from '../utils/categoryMeta';
import './TabNav.css';

/** @typedef {import('../types.js').CategoryKey} CategoryKey */

const CATEGORY_ACCENTS = {
  heroes: '#FF9900',
  'community-builders': '#1A9C3E',
  'user-groups': '#00A1C9',
  'cloud-clubs': '#BF0816',
  'kiro-ambassadors': '#8B5CF6',
  'aws-ambassadors': '#2D72D2',
  'golden-jackets': '#D4AF37',
  'kiro-events': '#7B61FF',
  'builder-events': '#32C9D3',
  'community-days': '#FF9900',
  'builder-lofts': '#FFB454',
  news: '#FF9900',
};

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Observe whether the first and last children of a horizontal scroll container
 * overflow its bounds. Drives edge-fade fallbacks and optional scroll buttons.
 */
function useOverflowEdges(scrollerRef, watchKey) {
  const [edges, setEdges] = useState({ key: watchKey, start: false, end: false });

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return undefined;

    const itemHost = scroller.children.length === 1 && scroller.firstElementChild.children.length > 1
      ? scroller.firstElementChild
      : scroller;
    const first = itemHost.firstElementChild;
    const last = itemHost.lastElementChild;
    if (!first || !last || first === last) {
      scroller.classList.remove('more-start', 'more-end');
      return undefined;
    }

    const commitEdges = (moreStart, moreEnd) => {
      scroller.classList.toggle('more-start', moreStart);
      scroller.classList.toggle('more-end', moreEnd);
      setEdges((current) => (
        current.key === watchKey && current.start === moreStart && current.end === moreEnd
          ? current
          : { key: watchKey, start: moreStart, end: moreEnd }
      ));
    };

    const syncFromMetrics = () => {
      const maxScroll = scroller.scrollWidth - scroller.clientWidth;
      const moreStart = maxScroll > 2 && scroller.scrollLeft > 2;
      const moreEnd = maxScroll > 2 && scroller.scrollLeft < maxScroll - 2;
      commitEdges(moreStart, moreEnd);
    };

    let startHidden = false;
    let endHidden = false;
    const observer = new IntersectionObserver((entries) => {
      for (const { target, intersectionRatio } of entries) {
        if (target === first) startHidden = intersectionRatio < 1;
        if (target === last) endHidden = intersectionRatio < 1;
      }
      commitEdges(startHidden, endHidden);
    }, { root: scroller, threshold: 1, rootMargin: '1px' });

    observer.observe(first);
    observer.observe(last);

    const resizeObserver = new ResizeObserver(syncFromMetrics);
    resizeObserver.observe(scroller);
    scroller.addEventListener('scroll', syncFromMetrics, { passive: true });

    return () => {
      observer.disconnect();
      resizeObserver.disconnect();
      scroller.removeEventListener('scroll', syncFromMetrics);
    };
  }, [scrollerRef, watchKey]);

  return edges.key === watchKey ? edges : { start: false, end: false };
}

/**
 * @param {{
 *   activeCategory: CategoryKey;
 *   onChange: (category: CategoryKey) => void;
 *   onPrefetch?: (category: CategoryKey) => void;
 *   darkMode: boolean;
 *   loading?: boolean;
 *   countries: string[];
 *   countryCounts: Record<string, number>;
 *   regions?: Array<{ id: string; label: string; icon: string }>;
 *   regionCounts?: Record<string, number>;
 *   selectedRegions: string[];
 *   onRegionChange: (regions: string[]) => void;
 *   selectedCountries: string[];
 *   onCountryChange: (countries: string[]) => void;
 *   tags?: string[];
 *   selectedTag?: string | null;
 *   onTagChange?: (tag: string | null) => void;
 *   section: 'community' | 'events';
 *   isEventToolbarView?: boolean;
 *   searchQuery?: string;
 *   onSearchChange?: (query: string) => void;
 * }} props
 */
export default function TabNav({
  activeCategory,
  onChange,
  onPrefetch,
  darkMode,
  loading = false,
  countries,
  countryCounts = {},
  regions = [],
  regionCounts = {},
  selectedRegions,
  onRegionChange,
  selectedCountries,
  onCountryChange,
  tags = [],
  selectedTag = null,
  onTagChange,
  section = 'community',
  isEventToolbarView = false,
  searchQuery = '',
  onSearchChange,
}) {
  const surface = darkMode ? 'rgba(18, 30, 42, 0.78)' : 'rgba(255, 255, 255, 0.84)';
  const toolbarSurface = darkMode ? 'rgba(11, 21, 31, 0.66)' : 'rgba(243, 248, 253, 0.82)';
  const border = darkMode ? 'rgba(45, 63, 80, 0.72)' : 'rgba(204, 218, 232, 0.94)';
  const toolbarDivider = darkMode ? 'rgba(56, 80, 102, 0.45)' : 'rgba(196, 213, 229, 0.72)';
  const activeBg = darkMode ? 'rgba(36, 52, 71, 0.88)' : 'rgba(240, 247, 255, 0.94)';
  const activeText = darkMode ? '#FFFFFF' : '#0F1923';
  const inactiveText = darkMode ? '#93A6B7' : '#4C6A86';
  const hoverText = darkMode ? '#E6EFF7' : '#17324B';
  const hoverBg = darkMode ? 'rgba(255, 255, 255, 0.045)' : 'rgba(15, 25, 35, 0.04)';
  const divider = darkMode ? 'rgba(115, 145, 171, 0.32)' : 'rgba(134, 162, 190, 0.48)';
  const scrollBtnBg = darkMode ? 'rgba(12, 24, 36, 0.92)' : 'rgba(255, 255, 255, 0.94)';
  const scrollBtnBorder = darkMode ? 'rgba(115, 145, 171, 0.45)' : 'rgba(148, 176, 202, 0.72)';
  const scrollBtnText = darkMode ? '#DCE7F0' : '#17324B';
  const activeAccent = CATEGORY_ACCENTS[activeCategory] ?? '#FF9900';

  const tabs = section === 'events' ? EVENT_TABS : COMMUNITY_TABS;
  const hasFilters = regions.length > 0 || countries.length > 0;
  const showSearch = !['news', 'builder-events', 'kiro-events'].includes(activeCategory);
  // Community views, Builder Lofts, and Community Days share the unified Row 2
  // filter/search toolbar. Builder/Kiro Events render their own dedicated row
  // (BuilderEventFilters), so their location pickers stay inline on Row 1.
  const showUnifiedToolbar = !isEventToolbarView && activeCategory !== 'news';
  const showInlineFilters = isEventToolbarView && (hasFilters || loading);
  const showLocationControls = hasFilters || (loading && showUnifiedToolbar);
  const hasTags = tags.length > 0;

  const navRef = useRef(null);
  const tagsScrollerRef = useRef(null);
  const buttonRefs = useRef({});
  const searchInputRef = useRef(null);
  const isFirstRender = useRef(true);

  const tabEdges = useOverflowEdges(navRef, `${section}-${tabs.length}-${showInlineFilters}`);
  const tagEdges = useOverflowEdges(tagsScrollerRef, `${activeCategory}-${tags.length}`);

  useEffect(() => {
    const focusSearchOnSlash = (event) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable) return;
      if (!searchInputRef.current) return;
      event.preventDefault();
      searchInputRef.current.focus();
    };
    window.addEventListener('keydown', focusSearchOnSlash);
    return () => window.removeEventListener('keydown', focusSearchOnSlash);
  }, []);

  useEffect(() => {
    const attachWheelToHorizontal = (scroller) => {
      if (!scroller) return () => {};
      const scrollHorizontally = (event) => {
        if (event.ctrlKey || event.metaKey || event.defaultPrevented
          || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
        const maxScroll = scroller.scrollWidth - scroller.clientWidth;
        if (maxScroll <= 0 || event.deltaY === 0) return;
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? scroller.clientWidth : 1;
        const nextScroll = Math.max(0, Math.min(maxScroll, scroller.scrollLeft + event.deltaY * unit));
        if (nextScroll === scroller.scrollLeft) return;
        event.preventDefault();
        scroller.scrollLeft = nextScroll;
      };
      scroller.addEventListener('wheel', scrollHorizontally, { passive: false });
      return () => scroller.removeEventListener('wheel', scrollHorizontally);
    };

    const detachTabs = attachWheelToHorizontal(navRef.current);
    const detachTags = attachWheelToHorizontal(tagsScrollerRef.current);
    return () => {
      detachTabs();
      detachTags();
    };
  }, [showUnifiedToolbar]);

  // Smoothly scroll the active tab into view when it changes (without jumping the page)
  useEffect(() => {
    const activeBtn = buttonRefs.current[activeCategory];
    if (!activeBtn) return;

    if (isFirstRender.current) {
      isFirstRender.current = false;
      activeBtn.scrollIntoView({ block: 'nearest', inline: 'nearest', container: 'nearest' });
      return;
    }

    activeBtn.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'nearest',
      inline: 'nearest',
      container: 'nearest',
    });
  }, [activeCategory]);

  const scrollScrollerBy = useCallback((ref, direction) => {
    const el = ref.current;
    if (!el) return;
    const distance = Math.max(180, Math.round(el.clientWidth * 0.62));
    el.scrollBy({
      left: direction * distance,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }, []);

  const handleTabKeyDown = useCallback((event, index) => {
    let nextIndex = null;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = tabs.length - 1;
    if (nextIndex === null) return;

    event.preventDefault();
    const nextTab = tabs[nextIndex];
    const nextButton = buttonRefs.current[nextTab.key];
    nextButton?.focus();
    nextButton?.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'nearest',
      inline: 'nearest',
      container: 'nearest',
    });
    onPrefetch?.(nextTab.key);
  }, [onPrefetch, tabs]);

  const locationControls = (
    <>
      {regions.length > 0 ? (
        <RegionDropdown
          darkMode={darkMode}
          regions={regions}
          regionCounts={regionCounts}
          selectedRegions={selectedRegions}
          onRegionChange={onRegionChange}
        />
      ) : loading ? (
        <span className="category-toolbar-placeholder" aria-hidden="true">All Regions</span>
      ) : null}
      {countries.length > 0 ? (
        <CountryDropdown
          darkMode={darkMode}
          countries={countries}
          countryCounts={countryCounts}
          selectedCountries={selectedCountries}
          onCountryChange={onCountryChange}
          multiSelect
          className="px-3 py-1 text-xs"
          buttonStyle={{
            color: selectedCountries.length ? activeAccent : hoverText,
            background: 'transparent',
          }}
        />
      ) : loading ? (
        <span className="category-toolbar-placeholder" aria-hidden="true">All Countries</span>
      ) : null}
    </>
  );

  return (
    <div
      className={`category-nav-shell${hasFilters ? ' has-filters' : ''}`}
      style={{
        '--category-nav-surface': surface,
        '--category-toolbar-surface': toolbarSurface,
        '--category-nav-border': border,
        '--category-toolbar-divider': toolbarDivider,
        '--category-active-bg': activeBg,
        '--category-active-text': activeText,
        '--category-inactive-text': inactiveText,
        '--category-hover-text': hoverText,
        '--category-hover-bg': hoverBg,
        '--category-divider': divider,
        '--category-accent': activeAccent,
        '--category-scroll-btn-bg': scrollBtnBg,
        '--category-scroll-btn-border': scrollBtnBorder,
        '--category-scroll-btn-text': scrollBtnText,
      }}
    >
      {/* Row 1: Full-width category tabs */}
      <div className="category-tab-row">
        <div className="category-tab-viewport">
          {tabEdges.start && (
            <button
              type="button"
              className="category-tab-scroll-btn category-tab-scroll-btn--start"
              onClick={() => scrollScrollerBy(navRef, -1)}
              aria-label="Scroll categories left"
            >
              <CaretLeftIcon size={14} weight="bold" aria-hidden="true" />
            </button>
          )}

          <nav
            ref={navRef}
            role="tablist"
            aria-label={section === 'events' ? 'Event categories' : 'Community categories'}
            className="category-tab-list"
          >
            {tabs.map(({ label, key }, index) => {
              const isActive = key === activeCategory;
              const tabAccent = CATEGORY_ACCENTS[key] ?? '#FF9900';
              return (
                <button
                  key={key}
                  type="button"
                  ref={(el) => { buttonRefs.current[key] = el; }}
                  role="tab"
                  aria-selected={isActive}
                  tabIndex={isActive ? 0 : -1}
                  onClick={() => onChange(key)}
                  onPointerEnter={() => onPrefetch?.(key)}
                  onFocus={() => onPrefetch?.(key)}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                  className="category-tab-button"
                  style={{ '--tab-accent': tabAccent }}
                >
                  <span className="category-tab-dot" aria-hidden="true" />
                  <span className="category-tab-label" data-label={label}>{label}</span>
                </button>
              );
            })}
          </nav>

          {tabEdges.end && (
            <button
              type="button"
              className="category-tab-scroll-btn category-tab-scroll-btn--end"
              onClick={() => scrollScrollerBy(navRef, 1)}
              aria-label="Scroll categories right"
            >
              <CaretRightIcon size={14} weight="bold" aria-hidden="true" />
            </button>
          )}
        </div>

        {showInlineFilters && (
          <div className="category-inline-filters">
            {locationControls}
          </div>
        )}
      </div>

      {/* Row 2: Unified filter & search toolbar */}
      {showUnifiedToolbar && (
        <div className="category-toolbar-row" role="toolbar" aria-label="Directory filters and search">
          {showLocationControls && (
            <div className={`category-toolbar-locations${loading && !hasFilters ? ' is-loading' : ''}`}>
              {locationControls}
            </div>
          )}

          <div className={`category-toolbar-tags-viewport${hasTags ? '' : ' is-empty'}`}>
            {hasTags && tagEdges.start && (
              <button
                type="button"
                className="category-tab-scroll-btn category-tab-scroll-btn--compact category-tab-scroll-btn--start"
                onClick={() => scrollScrollerBy(tagsScrollerRef, -1)}
                aria-label="Scroll specialty filters left"
              >
                <CaretLeftIcon size={12} weight="bold" aria-hidden="true" />
              </button>
            )}

            <div
              ref={tagsScrollerRef}
              className={`category-toolbar-tags-wrap${hasTags ? '' : ' is-empty'}`}
            >
              {hasTags && (
                <div key={activeCategory} className="category-toolbar-tags-inner">
                  <TagFilter
                    tags={tags}
                    selected={selectedTag}
                    onChange={onTagChange}
                    darkMode={darkMode}
                  />
                </div>
              )}
            </div>

            {hasTags && tagEdges.end && (
              <button
                type="button"
                className="category-tab-scroll-btn category-tab-scroll-btn--compact category-tab-scroll-btn--end"
                onClick={() => scrollScrollerBy(tagsScrollerRef, 1)}
                aria-label="Scroll specialty filters right"
              >
                <CaretRightIcon size={12} weight="bold" aria-hidden="true" />
              </button>
            )}
          </div>

          {showSearch && (
            <label className="directory-search" style={{ color: inactiveText }}>
              <MagnifyingGlassIcon size={15} weight="bold" aria-hidden="true" />
              <span className="sr-only">Search this directory</span>
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(event) => onSearchChange?.(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') event.currentTarget.blur();
                }}
                placeholder="Search people, groups or places"
                aria-label={`Search ${activeCategory.replaceAll('-', ' ')}`}
              />
              {searchQuery ? (
                <button type="button" onClick={() => onSearchChange?.('')} aria-label="Clear search">
                  <XIcon size={14} weight="bold" aria-hidden="true" />
                </button>
              ) : (
                <kbd className="directory-search-kbd" aria-hidden="true">/</kbd>
              )}
            </label>
          )}
        </div>
      )}
    </div>
  );
}
