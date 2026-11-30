import { escapeHtml } from "./utils/html";

export {};

type Driver = {
  id: string;
  name: string;
  code: string;
  constructor: string;
  points: number;
  starts: number;
  classified: number;
  podiums: number;
  wins: number;
  dnfs: number;
  best: number;
  finishTotal: number;
  finishDeviation: number;
  maxPoints: number;
  rounds: Array<{ round: number; name: string; points: number; position: number | null; status: string }>;
};

type Race = {
  round?: string;
  raceName?: string;
  date?: string;
  Results?: any[];
};

type LegacyBridge = {
  nowY: number;
  jget: (path: string) => Promise<any>;
};

declare global {
  interface Window { RedlineLegacy?: LegacyBridge; }
}

const $ = <T extends HTMLElement>(id: string): T | null => document.getElementById(id) as T | null;
const root = $("v-engineering");
if (!root) throw new Error("Engineering Lab root is unavailable.");

const seasonSelect = $("engSeason") as HTMLSelectElement | null;
const driverSelect = $("engDriver") as HTMLSelectElement | null;
const status = $("engAnalysisStatus");
const legacy = window.RedlineLegacy;
let currentDrivers: Driver[] = [];
let currentRaces: Race[] = [];
let requestToken = 0;

function setStatus(message: string, state = ""): void {
  if (!status) return;
  status.textContent = message;
  status.dataset.state = state;
}

function numeric(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function driverName(result: any): string {
  const driver = result?.Driver || {};
  return [driver.givenName, driver.familyName].filter(Boolean).join(" ") || driver.driverId || "Unknown driver";
}

function positionOf(result: any): number | null {
  const n = Number(result?.position);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function isRetirement(statusText: string): boolean {
  return Boolean(statusText) && !/^(finished|\+\d+ laps?)$/i.test(statusText.trim());
}

function aggregate(races: Race[]): Driver[] {
  const map = new Map<string, Driver>();
  races.forEach((race, raceIndex) => {
    (race.Results || []).forEach((result: any) => {
      const id = result?.Driver?.driverId || String(result?.number || driverName(result));
      let item = map.get(id);
      if (!item) {
        item = {
          id,
          name: driverName(result),
          code: result?.Driver?.code || "",
          constructor: result?.Constructor?.name || "—",
          points: 0, starts: 0, classified: 0, podiums: 0, wins: 0, dnfs: 0,
          best: Infinity, finishTotal: 0, finishDeviation: 0, maxPoints: 0, rounds: [],
        };
        map.set(id, item);
      }
      const position = positionOf(result);
      const points = numeric(result?.points);
      const finishStatus = String(result?.status || "");
      item.points += points;
      item.starts += 1;
      item.maxPoints = Math.max(item.maxPoints, points);
      if (position !== null) {
        item.classified += 1;
        item.finishTotal += position;
        item.best = Math.min(item.best, position);
        if (position <= 3) item.podiums += 1;
        if (position === 1) item.wins += 1;
      } else if (isRetirement(finishStatus)) {
        item.dnfs += 1;
      }
      item.rounds.push({
        round: numeric(race.round) || raceIndex + 1,
        name: race.raceName || "Grand Prix " + (race.round || raceIndex + 1),
        points,
        position,
        status: finishStatus,
      });
    });
  });
  const drivers = [...map.values()];
  drivers.forEach(driver => {
    const mean = driver.classified ? driver.finishTotal / driver.classified : 0;
    driver.finishDeviation = driver.classified
      ? driver.rounds.filter(r => r.position !== null).reduce((sum, r) => sum + Math.abs((r.position as number) - mean), 0) / driver.classified
      : 0;
    driver.rounds.sort((a, b) => a.round - b.round);
  });
  return drivers.sort((a, b) => b.points - a.points || a.best - b.best || a.name.localeCompare(b.name));
}

function formatAverage(driver: Driver): string {
  return driver.classified ? (driver.finishTotal / driver.classified).toFixed(1) : "—";
}

function renderKpis(drivers: Driver[], races: Race[]): void {
  const host = $("engKpis");
  if (!host) return;
  const leader = drivers[0];
  const bestAverage = drivers.filter(d => d.classified).sort((a, b) => a.finishTotal / a.classified - b.finishTotal / b.classified)[0];
  const biggestHaul = drivers.reduce((best, d) => d.maxPoints > (best?.maxPoints || 0) ? d : best, drivers[0]);
  const cards = [
    ["SEASON LEADER", leader ? leader.name : "—", leader ? leader.points + " championship points" : "No classification data"],
    ["RACES ANALYSED", String(races.length), "Grand Prix classifications"],
    ["TOP AVERAGE FINISH", bestAverage ? bestAverage.name : "—", bestAverage ? formatAverage(bestAverage) + " average · classified starts" : "No classified starts"],
    ["BEST POINTS HAUL", biggestHaul ? biggestHaul.name : "—", biggestHaul ? biggestHaul.maxPoints + " points in one race" : "No points data"],
  ];
  host.innerHTML = cards.map(([label, value, detail]) =>
    '<article><span>' + escapeHtml(label) + '</span><b>' + escapeHtml(value) + '</b><small>' + escapeHtml(detail) + '</small></article>'
  ).join("");
}

function renderProfile(driver: Driver | undefined): void {
  const host = $("engDriverProfile");
  if (!host) return;
  if (!driver) {
    host.innerHTML = '<div class="state">No driver classification data is available for this season.</div>';
    return;
  }
  const average = formatAverage(driver);
  const reliability = driver.starts ? Math.round((driver.classified / driver.starts) * 100) : 0;
  const consistency = driver.classified ? driver.finishDeviation.toFixed(1) + " positions" : "—";
  const stats = [
    ["POINTS", driver.points.toLocaleString()],
    ["AVG FINISH", average],
    ["PODIUMS", String(driver.podiums)],
    ["WINS", String(driver.wins)],
    ["CLASSIFIED", driver.classified + " / " + driver.starts],
    ["RELIABILITY", reliability + "%"],
    ["DNF", String(driver.dnfs)],
    ["FINISH SPREAD", consistency],
  ];
  host.innerHTML = '<div class="eng-profile-title"><div><b>' + escapeHtml(driver.name) + '</b><small>' + escapeHtml(driver.constructor) + ' · ' + driver.starts + ' race starts</small></div><span>' + driver.points.toLocaleString() + ' PTS</span></div>' +
    '<div class="eng-profile-stats">' + stats.map(([label, value]) => '<div><small>' + escapeHtml(label) + '</small><b>' + escapeHtml(value) + '</b></div>').join("") + '</div>' +
    '<p class="eng-profile-note">Finish spread is the mean absolute deviation from this driver’s average classified finishing position. Reliability counts classified finishes against race starts; it is not a component-failure diagnosis.</p>';
}

function renderChart(driver: Driver | undefined): void {
  const host = $("engPointsChart");
  if (!host) return;
  if (!driver?.rounds.length) {
    host.innerHTML = '<div class="state">No round-by-round points are available.</div>';
    return;
  }
  const max = Math.max(1, ...driver.rounds.map(r => r.points));
  host.innerHTML = '<div class="eng-chart-bars">' + driver.rounds.map(round => {
    const height = Math.max(3, Math.round((round.points / max) * 100));
    return '<div class="eng-chart-col" title="' + escapeHtml(round.name + ": " + round.points + " points") + '"><b>' + round.points + '</b><i style="height:' + height + '%"></i><small>R' + round.round + '</small></div>';
  }).join("") + '</div><p class="eng-chart-caption">Highest single-round score: ' + max + ' points · bars show published Grand Prix points only</p>';
}

function renderRanking(drivers: Driver[]): void {
  const host = $("engRankingRows");
  if (!host) return;
  if (!drivers.length) {
    host.innerHTML = '<tr><td colspan="7">No driver classifications were returned for this season.</td></tr>';
    return;
  }
  host.innerHTML = drivers.map((driver, index) => {
    const consistency = driver.classified ? driver.finishDeviation.toFixed(1) : "—";
    return '<tr' + (index === 0 ? ' class="eng-rank-leader"' : "") + '><td>' + String(index + 1).padStart(2, "0") + '</td><td><b>' + escapeHtml(driver.name) + '</b><small>' + escapeHtml(driver.constructor) + '</small></td><td>' + driver.points + '</td><td>' + formatAverage(driver) + '</td><td>' + driver.podiums + '</td><td>' + driver.dnfs + '</td><td>' + consistency + '</td></tr>';
  }).join("");
}

function render(): void {
  const selected = driverSelect?.value || currentDrivers[0]?.id;
  const driver = currentDrivers.find(item => item.id === selected) || currentDrivers[0];
  renderKpis(currentDrivers, currentRaces);
  renderProfile(driver);
  renderChart(driver);
  renderRanking(currentDrivers);
}

async function loadSeason(year: number): Promise<void> {
  if (!legacy?.jget) {
    setStatus("The race-results API bridge is unavailable.", "error");
    return;
  }
  const token = ++requestToken;
  setStatus("Retrieving " + year + " race classifications…", "loading");
  const kpis = $("engKpis");
  if (kpis) kpis.innerHTML = '<article><span>LOADING</span><b>—</b><small>Fetching official results</small></article>';
  try {
    const data = await legacy.jget("/" + year + "/results/");
    if (token !== requestToken) return;
    const races: Race[] = data?.RaceTable?.Races || data?.MRData?.RaceTable?.Races || [];
    currentRaces = races.filter(race => Array.isArray(race.Results) && race.Results.length);
    currentDrivers = aggregate(currentRaces);
    if (driverSelect) {
      const previous = driverSelect.value;
      driverSelect.innerHTML = currentDrivers.map(driver => '<option value="' + escapeHtml(driver.id) + '">' + escapeHtml(driver.name) + ' · ' + escapeHtml(driver.constructor) + '</option>').join("");
      if (currentDrivers.some(driver => driver.id === previous)) driverSelect.value = previous;
    }
    render();
    setStatus(currentRaces.length
      ? "UPDATED · " + year + " · " + currentRaces.length + " GRAND PRIX CLASSIFICATIONS · SOURCE: JOLPICA F1 API"
      : "No completed Grand Prix classifications were returned for " + year + ".", currentRaces.length ? "success" : "empty");
  } catch (error) {
    if (token !== requestToken) return;
    console.error("Engineering Lab results request failed", error);
    currentDrivers = [];
    currentRaces = [];
    render();
    setStatus("Could not retrieve season results. Check the connection and try again.", "error");
  }
}

if (seasonSelect) {
  const currentYear = legacy?.nowY || new Date().getFullYear();
  seasonSelect.innerHTML = Array.from({ length: 16 }, (_, index) => currentYear - index)
    .map(year => '<option value="' + year + '">' + year + '</option>').join("");
  seasonSelect.value = String(currentYear);
  seasonSelect.addEventListener("change", () => loadSeason(Number(seasonSelect.value)));
}
driverSelect?.addEventListener("change", render);
$("engRefresh")?.addEventListener("click", () => loadSeason(Number(seasonSelect?.value || legacy?.nowY || new Date().getFullYear())));
loadSeason(Number(seasonSelect?.value || legacy?.nowY || new Date().getFullYear()));
