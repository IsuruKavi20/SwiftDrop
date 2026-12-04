package com.swiftdrop.backend.identity.service;

import com.swiftdrop.backend.identity.client.DirectoryClient;
import com.swiftdrop.backend.identity.client.DirectoryPerson;
import com.swiftdrop.backend.identity.config.IdentityProperties;
import com.swiftdrop.backend.identity.entity.AppUser;
import com.swiftdrop.backend.identity.entity.AppUserStatus;
import com.swiftdrop.backend.identity.exception.DirectoryUnavailableException;
import com.swiftdrop.backend.identity.exception.UnknownUserException;
import com.swiftdrop.backend.identity.repository.AppUserRepository;
import com.swiftdrop.backend.identity.repository.AppUserWriter;
import jakarta.persistence.EntityManager;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * The one thing other modules use to find people. Reads the local copy first (fast, works while auth is down);
 * asks the auth service only for someone we haven't copied yet.
 *
 * <pre>{@code
 * AppUser courier = userDirectory.require(courierId);   // exists and may be used, or UnknownUserException
 * }</pre>
 */
@Service
@org.springframework.modulith.NamedInterface("directory")
public class UserDirectory {

    private final AppUserRepository users;
    private final AppUserWriter writer;
    private final DirectoryClient directory;
    private final EntityManager entityManager;
    private final IdentityProperties properties;

    UserDirectory(AppUserRepository users, AppUserWriter writer, DirectoryClient directory,
                  EntityManager entityManager, IdentityProperties properties) {
        this.users = users;
        this.writer = writer;
        this.directory = directory;
        this.entityManager = entityManager;
        this.properties = properties;
    }

    /** The person, copying them from auth the first time. Empty if auth doesn't know them. */
    @Transactional
    public Optional<AppUser> get(UUID id) {
        Optional<AppUser> local = users.findById(id);
        if (local.isPresent() && local.get().getStatus() != AppUserStatus.PENDING_SYNC) {
            return local;
        }
        Instant lookedUpAt = Instant.now();
        Optional<DirectoryPerson> remote = directory.get(id, false);
        if (remote.isEmpty()) {
            return Optional.empty();
        }
        writer.saveFromDirectory(remote.get(), lookedUpAt);
        // The writer uses SQL, so JPA's remembered placeholder is now old: forget it and read the fresh row
        local.ifPresent(entityManager::detach);
        return users.findById(id);
    }

    /**
     * Like {@link #require}, but asks the auth service now and updates the copy first. For rare admin actions that
     * depend on a change the admin may have made moments ago (e.g. giving the Courier role), which the copy only
     * learns of at the next refresh. If auth can't be reached, it falls back to the copy.
     */
    @Transactional
    public AppUser requireFresh(UUID id) {
        if (!properties.directoryEnabled()) {
            return require(id);   // no service client configured: the copy is all we have
        }
        Optional<DirectoryPerson> remote;
        Instant lookedUpAt = Instant.now();
        try {
            remote = directory.get(id, false);
        } catch (DirectoryUnavailableException unavailable) {
            return require(id);
        }
        if (remote.isEmpty()) {
            throw new UnknownUserException(id);
        }
        writer.saveFromDirectory(remote.get(), lookedUpAt);
        // The writer uses SQL, so a row JPA already loaded is now old: forget it and read the fresh one
        users.findById(id).ifPresent(entityManager::detach);
        return users.findById(id).filter(AppUser::isActive).orElseThrow(() -> new UnknownUserException(id));
    }

    /**
     * Ensures an admin-approved courier exists in {@code app_users} with the {@code COURIER} role.
     * When the Directory API is configured (production), this always reads authoritatively from the auth service
     * via {@link #requireFresh(UUID)}. When directory sync is disabled (local dev without a service client), it
     * creates or updates the local copy so an admin can provision a newly approved courier immediately, while still
     * refusing blocked or deleted accounts.
     */
    @Transactional
    public AppUser ensureApprovedCourier(UUID id, String name) {
        if (properties.directoryEnabled()) {
            return requireFresh(id);
        }
        Optional<AppUser> local = users.findById(id);
        if (local.isPresent() && local.get().getStatus() != AppUserStatus.PENDING_SYNC) {
            AppUser existing = local.get();
            if (!existing.isActive()) {
                throw new UnknownUserException(id);
            }
            boolean needsRole = !existing.hasRole("COURIER");
            boolean needsName = existing.getName().isEmpty() && name != null && !name.isBlank();
            if (needsName) {
                writer.setName(id, name.trim());
            }
            if (needsRole) {
                java.util.LinkedHashSet<String> updatedRoles = new java.util.LinkedHashSet<>(existing.getRoles());
                updatedRoles.add("COURIER");
                writer.replaceRoles(id, updatedRoles);
            }
            if (needsName || needsRole) {
                entityManager.detach(existing);
                return users.findById(id).filter(AppUser::isActive).orElseThrow(() -> new UnknownUserException(id));
            }
            return existing;
        }
        String cleanName = (name == null || name.isBlank()) ? null : name.trim();
        writer.save(new DirectoryPerson(id, cleanName, null, AppUserStatus.ACTIVE, true,
                List.of("COURIER", "CUSTOMER"), null, null));
        local.ifPresent(entityManager::detach);
        return users.findById(id).filter(AppUser::isActive).orElseThrow(() -> new UnknownUserException(id));
    }

    /** The person if they exist and may be used (not blocked or deleted); otherwise UnknownUserException. */
    @Transactional
    public AppUser require(UUID id) {
        return get(id).filter(AppUser::isActive).orElseThrow(() -> new UnknownUserException(id));
    }

    /**
     * The person calling us, from their access token. The first time we see them (or while their row is still a
     * placeholder), they are copied from the token's own claims, so this works even when the directory is off.
     * A valid token means auth considers them usable right now; the refresh fills in the rest (photo etc.).
     */
    @Transactional
    public AppUser caller(Jwt token) {
        UUID id = UUID.fromString(token.getSubject());
        Optional<AppUser> local = users.findById(id);
        String tokenName = token.getClaimAsString("name");
        List<String> tokenRoles = token.getClaimAsStringList("roles");
        if (local.isPresent() && local.get().getStatus() != AppUserStatus.PENDING_SYNC) {
            AppUser existing = local.get();
            boolean changed = false;
            // Copied from a token that had no name (e.g. right after sign-up): fill it in once a token carries one
            if (existing.getName().isEmpty() && tokenName != null && !tokenName.isBlank()
                    && existing.getStatus() != AppUserStatus.DELETED) {
                writer.setName(id, tokenName.trim());
                changed = true;
            }
            // When directory sync is disabled, keep local roles aligned with the verified JWT so newly granted roles
            // (e.g. COURIER after admin approval) take effect immediately without waiting for an external sync.
            if (!properties.directoryEnabled() && existing.isActive() && tokenRoles != null && !tokenRoles.isEmpty()) {
                java.util.Set<String> currentRoles = existing.getRoles();
                java.util.LinkedHashSet<String> freshRoles = new java.util.LinkedHashSet<>(tokenRoles);
                if (!currentRoles.equals(freshRoles)) {
                    writer.replaceRoles(id, freshRoles);
                    changed = true;
                }
            }
            if (changed) {
                entityManager.detach(existing);
                return users.findById(id).orElseThrow();
            }
            return existing;
        }
        writer.save(new DirectoryPerson(id, tokenName, null, AppUserStatus.ACTIVE, true,
                tokenRoles, null, null));
        local.ifPresent(entityManager::detach);
        return users.findById(id).orElseThrow();
    }

    /** Active people with this role, from the local copy, e.g. listByRole("COURIER"). */
    @Transactional(readOnly = true)
    public List<AppUser> listByRole(String role) {
        return users.findByRolesContainingAndActiveTrue(role);
    }

    /** Asked live, never stored: only call it when you are about to send an email. */
    public Optional<String> email(UUID id) {
        return directory.get(id, true).map(DirectoryPerson::email);
    }
}
