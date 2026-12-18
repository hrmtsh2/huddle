console.log("popup.js loaded successfully");

import { state } from './state.js';
import {
  addAllCurrentWindowBtn, groupByDomainBtn, deduplicateTabsBtn, suspendTabsBtn,
  addToNewGroupBtn, addToExistingGroupBtn, closeSelectedTabsBtn, removeFromGroupBtn,
  suspendSelectedTabsBtn, selectAllBtn, selectNoneBtn, selectCurrentWindowBtn,
  selectFilteredBtn, tabSearchInput, clearSearchBtn, contentSearchBtn, contentSearchInput,
  mergeSelectedGroupsBtn, clearGroupSelectionBtn, activeGroupsList, sidePanelButton, tabsListContainer, existingGroupSelect, searchGroupFilter
} from './dom.js';

import { loadAllTabs, handleSearch, clearSearch, selectAllTabs, selectNoTabs, selectCurrentWindowTabs, selectFilteredTabs, updateSelectionCount } from './tabs.js';
import {
  refreshActiveGroups, updateSearchGroupFilter, groupTabsByDomain, removeDuplicateTabs,
  suspendInactiveTabs, addAllCurrentWindowTabsToGroup, addSelectedTabsToNewGroup,
  addSelectedTabsToExistingGroup, closeSelectedTabs, removeSelectedTabsFromGroup,
  suspendSelectedTabs, mergeSelectedGroups, clearGroupSelection, updateGroupSelectionCount
} from './groups.js';
import { updateIndexStats, performContentSearch } from './content-search.js';
import { initSummaryCache } from './summarise.js';

document.addEventListener('DOMContentLoaded', init);

async function init() {
  try {
    if (!chrome.sidePanel){
      sidePanelButton?.style.setProperty('display', 'none');
    }
    const currentWindow = await chrome.windows.getCurrent();
    state.currentWindowId = currentWindow.id;
    const { aiFeaturesEnabled } = await chrome.storage.local.get(['aiFeaturesEnabled']);
    state.aiFeaturesEnabled = !!aiFeaturesEnabled;
    await initSummaryCache();
    state.contentStore = new TabContentStore();
    await state.contentStore.init();

    await loadAllTabs();
    await refreshActiveGroups();
    await updateSearchGroupFilter();
    await updateIndexStats();
    setupEventListeners();
    setupCollapsibles();
    if (document.body.classList.contains("side-panel")){
      setupLiveRefresh();
    }
  } catch (error) {
    console.error(`popup.js: init error: ${error}`);
    activeGroupsList.innerHTML = '<p class="empty-message">error loading</p>';
  }
}

function setupEventListeners() {

  sidePanelButton?.addEventListener('click', openSidePanel);
  addAllCurrentWindowBtn.addEventListener('click', addAllCurrentWindowTabsToGroup);
  groupByDomainBtn.addEventListener('click', groupTabsByDomain);
  deduplicateTabsBtn.addEventListener('click', removeDuplicateTabs);
  suspendTabsBtn.addEventListener('click', suspendInactiveTabs);

  addToNewGroupBtn.addEventListener('click', addSelectedTabsToNewGroup);
  addToExistingGroupBtn.addEventListener('click', addSelectedTabsToExistingGroup);
  closeSelectedTabsBtn.addEventListener('click', closeSelectedTabs);
  removeFromGroupBtn.addEventListener('click', removeSelectedTabsFromGroup);
  suspendSelectedTabsBtn.addEventListener('click', suspendSelectedTabs);

  selectAllBtn.addEventListener('click', selectAllTabs);
  selectNoneBtn.addEventListener('click', selectNoTabs);
  selectCurrentWindowBtn.addEventListener('click', selectCurrentWindowTabs);
  selectFilteredBtn.addEventListener('click', selectFilteredTabs);

  tabSearchInput.addEventListener('input', handleSearch);
  clearSearchBtn.addEventListener('click', clearSearch);

  contentSearchBtn.addEventListener('click', () => {
    performContentSearch();
  });
  contentSearchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') performContentSearch();
  });

  mergeSelectedGroupsBtn.addEventListener('click', mergeSelectedGroups);
  clearGroupSelectionBtn.addEventListener('click', clearGroupSelection);
}

function setupCollapsibles() {
  document.querySelectorAll('.collapsible-header').forEach(header => {
    header.addEventListener('click', () => {
      const target = document.getElementById(header.dataset.target);
      const icon = header.querySelector('.collapse-icon');
      target.classList.toggle('collapsed');
      icon.textContent = target.classList.contains('collapsed') ? '►' : '▼';
    });
  });
}

let refreshTimer = null;
let refreshing = false;
let refreshQueued = false;

function scheduleRefresh(){
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(runRefresh, 450);
}

async function runRefresh(){
  if (refreshing){
    refreshQueued = true;
    return;
  }
  refreshing = true;
  const tabsScroll = tabsListContainer.scrollTop;
  const pageScroll = document.documentElement.scrollTop;
  const existingVal = existingGroupSelect.value;
  const filterVal = searchGroupFilter.value;

  try {
    await loadAllTabs();
    await refreshActiveGroups();
    await updateSearchGroupFilter();

    const liveTabIds = new Set(state.allTabs.map(t => t.id));
    for (const id of state.selectedTabIds) {
      if (!liveTabIds.has(id)) state.selectedTabIds.delete(id);
    }
    updateSelectionCount();

    const liveGroupIds = new Set(
      [...activeGroupsList.querySelectorAll('.group-checkbox')].map(cb => parseInt(cb.dataset.groupId))
    );
    for (const id of state.selectedGroupIds) {
      if (!liveGroupIds.has(id)) state.selectedGroupIds.delete(id);
    }
    updateGroupSelectionCount();

    if ([...existingGroupSelect.options].some(o => o.value === existingVal)) {
      existingGroupSelect.value = existingVal;
    }
    if ([...searchGroupFilter.options].some(o => o.value === filterVal)) {
      searchGroupFilter.value = filterVal;
    }
    tabsListContainer.scrollTop = tabsScroll;
    document.documentElement.scrollTop = pageScroll;
  } catch (e) {
    console.log(`popup.js: live refresh failed: ${e}`);
  } finally {
    refreshing = false;
    if (refreshQueued) {
      refreshQueued = false;
      scheduleRefresh();
    }
  }
}

function setupLiveRefresh() {
  [
    chrome.tabs.onCreated,
    chrome.tabs.onRemoved,
    chrome.tabs.onMoved,
    chrome.tabs.onAttached,
    chrome.tabs.onDetached,
    chrome.tabGroups.onCreated,
    chrome.tabGroups.onUpdated,
    chrome.tabGroups.onRemoved,
  ].forEach(ev => ev.addListener(scheduleRefresh));

  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (
      changeInfo.status === 'complete' ||
      changeInfo.title !== undefined ||
      changeInfo.url !== undefined ||
      changeInfo.groupId !== undefined ||
      changeInfo.discarded !== undefined
    ) {
      scheduleRefresh();
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.aiFeaturesEnabled) {
      state.aiFeaturesEnabled = !!changes.aiFeaturesEnabled.newValue;
      scheduleRefresh();
    }
  });
}

function openSidePanel() {
  chrome.sidePanel.open({ windowId: state.currentWindowId }).then(() => window.close());
}
