// The fixed-window request limit, proved, compiled to JS for src/lib/server/request-limit.ts.
//
// The rule in one sentence: in one window a caller gets exactly the first `max` requests, and a
// refused caller is told the exact second the next window opens.
//
// Assumed, not proved: D1 counts each hit once per (scope, caller, window), which the single
// INSERT ... ON CONFLICT ... RETURNING statement gives. When D1 is down the wrapper allows the request.
module RequestLimitCore {
  // Whole seconds and counts, as plain JS numbers (exact below 2^53).
  newtype {:nativeType "number", "long"} Num = x: int | 0 <= x < 0x20_0000_0000_0000

  // ---- The functions the TS calls ----

  function WindowStart(now: Num, window: Num): Num
    requires window > 0
  {
    now - now % window
  }

  function WithinLimit(hits: Num, max: Num): bool { hits <= max }

  // 0 when this hit is allowed, else the seconds until the window ends.
  function RetryAfter(hits: Num, max: Num, now: Num, window: Num): Num
    requires window > 0 && now as int + window as int < 0x20_0000_0000_0000
  {
    if WithinLimit(hits, max) then 0 else window - now % window
  }

  // ---- What is proved about them ----

  lemma WindowHoldsNow(now: Num, window: Num)
    requires window > 0
    ensures WindowStart(now, window) as int <= now as int < WindowStart(now, window) as int + window as int
  {}

  lemma StartIsAMultiple(now: int, window: int)
    requires window > 0 && now >= 0
    ensures (now - now % window + window) % window == 0
  {
    assert now == window * (now / window) + now % window;
    assert now - now % window + window == window * (now / window + 1);
    MultipleMod(now / window + 1, window);
  }

  // Written out because the solver does not find it alone: r = window * (k - q) with 0 <= r < window
  // leaves only k == q.
  lemma MultipleMod(k: int, window: int)
    requires window > 0
    ensures (window * k) % window == 0
  {
    var product := window * k;
    var q, r := product / window, product % window;
    assert product == window * q + r;
    var gap := k - q;
    assert window * gap == r by { assert window * gap == window * k - window * q; }
    if gap >= 1 { AtLeast(window, gap); }
    if gap <= -1 { AtLeast(window, -gap); assert window * gap == -(window * -gap); }
  }

  lemma AtLeast(window: int, n: int)
    requires window > 0 && n >= 1
    ensures window * n >= window
  {}

  // Coming back after RetryAfter lands exactly on the start of a new window, and never waits longer
  // than one window.
  lemma RetryAfterOpensTheNextWindow(hits: Num, max: Num, now: Num, window: Num)
    requires window > 0 && now as int + window as int < 0x20_0000_0000_0000
    requires !WithinLimit(hits, max)
    ensures 0 < RetryAfter(hits, max, now, window) <= window
    ensures WindowStart(now + RetryAfter(hits, max, now, window), window)
         == now + RetryAfter(hits, max, now, window)
    ensures WindowStart(now + RetryAfter(hits, max, now, window), window) != WindowStart(now, window)
  {
    StartIsAMultiple(now as int, window as int);
  }

  lemma AllowedIffNoWait(hits: Num, max: Num, now: Num, window: Num)
    requires window > 0 && now as int + window as int < 0x20_0000_0000_0000
    ensures RetryAfter(hits, max, now, window) == 0 <==> WithinLimit(hits, max)
  {}

  // The model: one caller's request times, in any order. Hits counts those in the window that begins
  // at `start`; Let counts those the limiter let through.
  ghost function Hits(times: seq<Num>, window: Num, start: Num): nat
    requires window > 0
  {
    if |times| == 0 then 0
    else Hits(times[..|times| - 1], window, start)
         + (if WindowStart(times[|times| - 1], window) == start then 1 else 0)
  }

  ghost function Let(times: seq<Num>, window: Num, max: Num, start: Num): nat
    requires window > 0 && |times| < 0x20_0000_0000_0000
  {
    if |times| == 0 then 0
    else
      HitsBounded(times, window, start);
      Let(times[..|times| - 1], window, max, start)
      + (if WindowStart(times[|times| - 1], window) == start
            && WithinLimit(Hits(times, window, start) as Num, max) then 1 else 0)
  }

  lemma HitsBounded(times: seq<Num>, window: Num, start: Num)
    requires window > 0
    ensures Hits(times, window, start) <= |times|
  {}

  // However many requests arrive, a window lets through exactly the first `max` of them.
  lemma ExactlyMaxPerWindow(times: seq<Num>, window: Num, max: Num, start: Num)
    requires window > 0 && |times| < 0x20_0000_0000_0000
    ensures Let(times, window, max, start)
         == (if Hits(times, window, start) <= max as int then Hits(times, window, start) else max as int)
  {
    if |times| > 0 { ExactlyMaxPerWindow(times[..|times| - 1], window, max, start); }
  }
}
