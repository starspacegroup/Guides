// Who may do what, proved, compiled to JS for src/lib/server/auth-guards.ts and
// src/lib/utils/auth-identity.ts.
//
// The rule in one sentence: nothing opens without a signed-in user, an admin page opens only for an
// admin or the owner, an owner page only for the owner, and without a configured owner id nobody is
// the owner.
//
// Assumed, not proved: the TypeScript wrapper reports the facts honestly (the session is valid, the
// ids were compared exactly, is_admin came from the database on this request).
module AccessCore {
  // An HTTP status; 0 means "go ahead". A plain JS number, so no big-number library is needed.
  newtype {:nativeType "number", "long"} Status = x: int | 0 <= x < 600

  const Allowed: Status := 0
  const Unauthorized: Status := 401
  const Forbidden: Status := 403

  // ---- The functions the TS calls ----

  // The user name is not a parameter: a login can be released and claimed by someone else.
  function IsOwner(ownerIdConfigured: bool, userIdIsOwnerId: bool, linkedIdIsOwnerId: bool): bool {
    ownerIdConfigured && (userIdIsOwnerId || linkedIdIsOwnerId)
  }

  function IsAdmin(isOwner: bool, storedAdmin: bool): bool { isOwner || storedAdmin }

  function UserGate(signedIn: bool): Status {
    if signedIn then Allowed else Unauthorized
  }

  function AdminGate(signedIn: bool, isOwner: bool, isAdmin: bool): Status {
    if !signedIn then Unauthorized else if IsAdmin(isOwner, isAdmin) then Allowed else Forbidden
  }

  function OwnerGate(signedIn: bool, isOwner: bool): Status {
    if !signedIn then Unauthorized else if isOwner then Allowed else Forbidden
  }

  // Unmasked names and addresses: the owner, and only after switching the reveal on.
  function MaySeePersonalData(isOwner: bool, revealOn: bool): bool { isOwner && revealOn }

  // ---- What is proved about them ----

  lemma NobodyPassesSignedOut(isOwner: bool, isAdmin: bool)
    ensures UserGate(false) == Unauthorized
    ensures AdminGate(false, isOwner, isAdmin) == Unauthorized
    ensures OwnerGate(false, isOwner) == Unauthorized
  {}

  lemma AdminGateExact(signedIn: bool, isOwner: bool, isAdmin: bool)
    ensures AdminGate(signedIn, isOwner, isAdmin) == Allowed <==> signedIn && (isOwner || isAdmin)
  {}

  lemma OwnerGateExact(signedIn: bool, isOwner: bool)
    ensures OwnerGate(signedIn, isOwner) == Allowed <==> signedIn && isOwner
  {}

  // The three gates are a ladder: whoever passes a higher one passes the ones below it.
  lemma GatesAreALadder(signedIn: bool, isOwner: bool, isAdmin: bool)
    ensures OwnerGate(signedIn, isOwner) == Allowed ==> AdminGate(signedIn, isOwner, isAdmin) == Allowed
    ensures AdminGate(signedIn, isOwner, isAdmin) == Allowed ==> UserGate(signedIn) == Allowed
  {}

  lemma NoOwnerIdNoOwner(userIdIsOwnerId: bool, linkedIdIsOwnerId: bool)
    ensures !IsOwner(false, userIdIsOwnerId, linkedIdIsOwnerId)
  {}

  // End to end: from the stored facts to the owner gate, the is_admin flag alone never opens it.
  lemma StoredAdminIsNotOwner(ownerIdConfigured: bool, storedAdmin: bool)
    ensures var owner := IsOwner(ownerIdConfigured, false, false);
            OwnerGate(true, owner) == Forbidden
            && AdminGate(true, owner, IsAdmin(owner, storedAdmin)) == (if storedAdmin then Allowed else Forbidden)
  {}

  lemma PersonalDataNeedsBoth(isOwner: bool, revealOn: bool)
    ensures MaySeePersonalData(isOwner, revealOn) ==> isOwner && revealOn
    ensures MaySeePersonalData(isOwner, revealOn) ==> OwnerGate(true, isOwner) == Allowed
  {}
}
