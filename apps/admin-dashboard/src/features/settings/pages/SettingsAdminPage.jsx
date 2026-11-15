import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  MoreVertical,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Shield,
  Trash2,
  UserPlus,
} from "lucide-react";
import { createPortal } from "react-dom";

import Modal from "../../../shared/components/Modal";
import Pagination from "../../../shared/components/Pagination";
import { EmptyState, ErrorState, LoadingState } from "../../../shared/components/States";
import StatusBadge from "../../../shared/components/StatusBadge";
import { useAuth } from "../../../features/auth/context/AuthContext";
import { useSettingsApi } from "../services/admin.service";
import { formatDate } from "../../../shared/utils/format";
import { hasFullAdminAccess } from "../../auth/admin-access";
import { isValidEmail } from "../../../shared/utils/validation";

const EMPTY_FORM = {
  fullName: "",
  email: "",
  password: "",
  confirmPassword: "",
  accessLevel: "standard",
};

const PAGE_SIZE = 20;

const validateAdminForm = ({
  fullName,
  email,
  password,
  confirmPassword,
  accessLevel,
}) => {
  const name = fullName.trim();
  const normalizedEmail = email.trim();

  if (!name || name.length < 2) {
    return "Full name must be at least 2 characters.";
  }

  if (name.length > 80) {
    return "Full name must not exceed 80 characters.";
  }

  if (!isValidEmail(normalizedEmail)) {
    return "Enter a valid email address.";
  }

  if (password.length < 8) {
    return "Password must be at least 8 characters.";
  }

  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
    return "Password must include upper and lower case letters and a number.";
  }

  if (new TextEncoder().encode(password).length > 72) {
    return "Password must not exceed 72 bytes.";
  }

  if (!["full", "standard"].includes(accessLevel)) {
    return "Choose a valid access level.";
  }

  if (password !== confirmPassword) {
    return "Passwords do not match.";
  }

  return "";
};

const SettingsAdminPage = () => {
  const api = useSettingsApi();
  const { admin } = useAuth();
  const canManageAdmins = hasFullAdminAccess(admin);

  const [admins, setAdmins] = useState(null);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState(null);
  const pageRef = useRef(page);
  pageRef.current = page;
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [accessAdmin, setAccessAdmin] = useState(null);
  const [selectedAccessLevel, setSelectedAccessLevel] = useState("standard");
  const [accessError, setAccessError] = useState("");
  const [isChangingAccess, setIsChangingAccess] = useState(false);
  const [actionMenu, setActionMenu] = useState(null);
  const [emailAdmin, setEmailAdmin] = useState(null);
  const [emailForm, setEmailForm] = useState({ email: "", password: "" });
  const [emailError, setEmailError] = useState("");
  const [isUpdatingEmail, setIsUpdatingEmail] = useState(false);
  const [deleteAdmin, setDeleteAdmin] = useState(null);
  const [deleteForm, setDeleteForm] = useState({
    password: "",
    confirmation: "",
  });
  const [deleteError, setDeleteError] = useState("");
  const [isDeletingAdmin, setIsDeletingAdmin] = useState(false);
  const requestSequence = useRef(0);
  const mounted = useRef(false);

  const loadAdmins = useCallback(async (failurePrefix = "") => {
    if (!canManageAdmins || !mounted.current) return;
    const sequence = ++requestSequence.current;

    setError("");
    setAdmins(null);
    setPagination(null);

    try {
      const requestedPage = pageRef.current;
      const result = await api.listAdmins({ page: requestedPage, limit: PAGE_SIZE });
      if (sequence !== requestSequence.current) return;
      const lastPage = Math.max(1, result.pagination.totalPages);
      if (requestedPage > lastPage) {
        setPage(lastPage);
        return;
      }
      setAdmins(result.admins);
      setPagination(result.pagination);
    } catch (err) {
      if (sequence === requestSequence.current) setError(`${typeof failurePrefix === "string" ? failurePrefix : ""}${err.message}`);
    }
  }, [api, canManageAdmins]);

  useEffect(() => {
    mounted.current = true;
    if (canManageAdmins) {
      loadAdmins();
    }
    return () => {
      mounted.current = false;
      requestSequence.current += 1;
    };
  }, [canManageAdmins, loadAdmins, page]);

  useEffect(() => {
    if (!actionMenu) return;
    document
      .getElementById(`admin-action-menu-${actionMenu.item.id}`)
      ?.querySelector("button")
      ?.focus();
  }, [actionMenu]);

  const closeActionMenu = (restoreFocus = false) => {
    if (restoreFocus) actionMenu?.trigger?.focus();
    setActionMenu(null);
  };

  const toggleActionMenu = (event, item) => {
    if (actionMenu?.item.id === item.id) {
      closeActionMenu(true);
      return;
    }

    const trigger = event.currentTarget;
    const triggerBounds = trigger.getBoundingClientRect();
    const menuWidth = 190;
    const menuHeight = 130;
    const viewportPadding = 8;
    const left = Math.max(
      viewportPadding,
      Math.min(
        triggerBounds.right - menuWidth,
        window.innerWidth - menuWidth - viewportPadding
      )
    );
    const top =
      triggerBounds.bottom + menuHeight <=
      window.innerHeight - viewportPadding
        ? triggerBounds.bottom + 4
        : Math.max(viewportPadding, triggerBounds.top - menuHeight);

    setActionMenu({ item, trigger, position: { left, top } });
  };

  const handleChange = (event) => {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    if (formError) setFormError("");
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setFormError("");
    setSuccess("");

    const validationError = validateAdminForm(form);
    if (validationError) {
      setFormError(validationError);
      return;
    }

    setIsSubmitting(true);

    try {
      const payload = {
        fullName: form.fullName.trim(),
        email: form.email.trim().toLowerCase(),
        password: form.password,
        confirmPassword: form.confirmPassword,
        accessLevel: form.accessLevel,
      };

      const result = await api.createAdmin(payload);
      if (!mounted.current) return;

      setSuccess(result.message || "Admin account created successfully.");
      setForm(EMPTY_FORM);
      setIsModalOpen(false);
      if (pageRef.current !== 1) {
        setPage(1);
      } else {
        await loadAdmins("Admin was created, but the admin list could not be refreshed: ");
      }
    } catch (err) {
      if (mounted.current) setFormError(err.message);
    } finally {
      if (mounted.current) setIsSubmitting(false);
    }
  };

  const openAccessDialog = (item) => {
    closeActionMenu();
    setAccessAdmin(item);
    setSelectedAccessLevel(item.accessLevel);
    setAccessError("");
  };

  const closeAccessDialog = () => {
    if (isChangingAccess) return;
    setAccessAdmin(null);
    setAccessError("");
  };

  const handleAccessUpdate = async (event) => {
    event.preventDefault();
    if (!accessAdmin || selectedAccessLevel === accessAdmin.accessLevel) return;

    setIsChangingAccess(true);
    setAccessError("");
    setError("");
    setSuccess("");

    try {
      const result = await api.updateAdminAccess(
        accessAdmin.id,
        selectedAccessLevel
      );
      if (!mounted.current) return;
      setAdmins((current) =>
        (current || []).map((item) =>
          item.id === result.admin.id ? result.admin : item
        )
      );
      setSuccess(
        `${accessAdmin.fullName || accessAdmin.email} now has ${
          selectedAccessLevel === "full" ? "Full Access" : "Standard Access"
        }.`
      );
      setAccessAdmin(null);
      await loadAdmins("Access was updated, but the admin list could not be refreshed: ");
    } catch (err) {
      if (mounted.current) setAccessError(err.message);
    } finally {
      if (mounted.current) setIsChangingAccess(false);
    }
  };

  const openEmailDialog = (item) => {
    closeActionMenu();
    setEmailAdmin(item);
    setEmailForm({ email: item.email || "", password: "" });
    setEmailError("");
  };

  const closeEmailDialog = () => {
    if (isUpdatingEmail) return;
    setEmailAdmin(null);
    setEmailForm({ email: "", password: "" });
    setEmailError("");
  };

  const handleEmailUpdate = async (event) => {
    event.preventDefault();
    setEmailError("");

    const normalizedEmail = emailForm.email.trim().toLowerCase();
    if (!isValidEmail(normalizedEmail)) {
      setEmailError("Enter a valid email address.");
      return;
    }
    if (!emailForm.password) {
      setEmailError("Enter your password to confirm this change.");
      return;
    }

    setIsUpdatingEmail(true);
    try {
      const result = await api.updateAdminEmail(emailAdmin.id, {
        email: normalizedEmail,
        password: emailForm.password,
      });
      if (!mounted.current) return;
      setSuccess(result.message || "Verification link sent to the new email.");
      setEmailAdmin(null);
      setEmailForm({ email: "", password: "" });
      setActionMenu(null);
      await loadAdmins("Verification was requested, but the admin list could not be refreshed: ");
    } catch (err) {
      if (mounted.current) setEmailError(err.message);
    } finally {
      if (mounted.current) setIsUpdatingEmail(false);
    }
  };

  const openDeleteDialog = (item) => {
    closeActionMenu();
    setDeleteAdmin(item);
    setDeleteForm({ password: "", confirmation: "" });
    setDeleteError("");
  };

  const closeDeleteDialog = () => {
    if (isDeletingAdmin) return;
    setDeleteAdmin(null);
    setDeleteForm({ password: "", confirmation: "" });
    setDeleteError("");
  };

  const handleAdminDeactivation = async (event) => {
    event.preventDefault();
    setDeleteError("");

    if (deleteForm.confirmation !== "DELETE") {
      setDeleteError('Type "DELETE" exactly to confirm deactivation.');
      return;
    }
    if (!deleteForm.password) {
      setDeleteError("Enter your password to confirm this action.");
      return;
    }

    setIsDeletingAdmin(true);
    try {
      const result = await api.deactivateAdmin(deleteAdmin.id, {
        password: deleteForm.password,
        confirmation: deleteForm.confirmation,
      });
      if (!mounted.current) return;
      setAdmins((current) =>
        (current || []).map((item) =>
          item.id === deleteAdmin.id
            ? { ...item, status: "deactivated" }
            : item
        )
      );
      setSuccess(result.message || "Admin account deactivated.");
      setDeleteAdmin(null);
      setDeleteForm({ password: "", confirmation: "" });
      await loadAdmins("Admin was deactivated, but the table could not be refreshed: ");
    } catch (err) {
      if (mounted.current) setDeleteError(err.message);
    } finally {
      if (mounted.current) setIsDeletingAdmin(false);
    }
  };

  if (!canManageAdmins) {
    return (
      <section className="card settings-card settings-admin-card">
        <div className="state state-error">
          <ShieldAlert size={28} aria-hidden="true" />
          <strong>Access restricted</strong>
          <p>
            Only admins with the <code>manageAdmins</code> permission can view or manage other admin accounts.
          </p>
        </div>
      </section>
    );
  }

  return (
    <>
      <section className="card settings-card settings-admin-card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Admin Management</h2>
        {admins && <p className="settings-admin-count">{pagination.total} {pagination.total === 1 ? "administrator" : "administrators"} listed</p>}
          </div>

          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setIsModalOpen(true)}
          >
            <Plus size={16} aria-hidden="true" />
            Add admin
          </button>
        </div>

        {success && (
          <div className="notice success-note" role="status">
            <CheckCircle2 size={16} aria-hidden="true" />
            {success}
          </div>
        )}

        {error ? (
          <ErrorState message={error} onRetry={() => loadAdmins()} />
        ) : !admins ? (
          <LoadingState label="Loading admin accounts…" />
        ) : admins.length === 0 ? (
          <EmptyState
            title="No admin accounts found"
            message="Create the first admin account to start managing the dashboard."
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Administrator</th>
                  <th scope="col">Email</th>
                  <th scope="col">Account status</th>
                  <th scope="col">Access level</th>
                  <th scope="col">Created</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {admins.map((item) => (
                  <tr key={item.id}>
                    <td className="settings-admin-name">
                      <strong>{item.fullName || "Not provided"}</strong>
                    </td>
                    <td className="settings-admin-email" data-label="Email">
                      <span className="admin-email-value">{item.email}</span>
                      <span
                        className={`badge ${
                          item.pendingEmail
                            ? "badge-warning"
                            : item.isEmailVerified
                              ? "badge-success"
                              : "badge-warning"
                        }`}
                      >
                        {item.pendingEmail
                          ? "Verification pending"
                          : item.isEmailVerified
                            ? "Verified"
                            : "Unverified"}
                      </span>
                      {item.pendingEmail && (
                        <span className="admin-pending-email">
                          New: {item.pendingEmail}
                        </span>
                      )}
                    </td>
                    <td className="settings-admin-status" data-label="Account status">
                      <StatusBadge value={item.status} />
                    </td>
                    <td className="settings-admin-access" data-label="Access level">
                      {item.accessLevel === "full" ? (
                        <span className="badge badge-brand">
                          <ShieldCheck size={12} aria-hidden="true" />
                          Full access
                        </span>
                      ) : (
                        <span className="badge badge-neutral">Standard access</span>
                      )}
                    </td>
                    <td className="settings-admin-created" data-label="Created">{formatDate(item.createdAt)}</td>
                    <td className="cell-actions">
                      <div className="action-row" style={{ justifyContent: "flex-end" }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm admin-action-trigger"
                          aria-label={`More actions for ${item.fullName || item.email}`}
                          aria-haspopup="menu"
                          aria-expanded={actionMenu?.item.id === item.id}
                          onClick={(event) => toggleActionMenu(event, item)}
                        >
                          <MoreVertical size={16} aria-hidden="true" />
                        </button>
                      </div>
                      {actionMenu?.item.id === item.id &&
                        createPortal(
                          <>
                            <button
                              type="button"
                              className="admin-action-dismiss"
                              aria-label="Close action menu"
                              onClick={() => closeActionMenu(true)}
                            />
                            <div
                              id={`admin-action-menu-${item.id}`}
                              className="admin-action-menu"
                              role="menu"
                              aria-label={`Actions for ${item.fullName || item.email}`}
                              style={actionMenu.position}
                            >
                              <button
                                type="button"
                                onClick={() => openAccessDialog(item)}
                                role="menuitem"
                              >
                                <Shield size={16} aria-hidden="true" />
                                Change access
                              </button>
                              <button
                                type="button"
                                onClick={() => openEmailDialog(item)}
                                role="menuitem"
                              >
                                <UserPlus size={16} aria-hidden="true" />
                                Edit email
                              </button>
                              <button
                                type="button"
                                onClick={() => openDeleteDialog(item)}
                                className="admin-action-destructive"
                                role="menuitem"
                              >
                                <Trash2 size={16} aria-hidden="true" />
                                Delete admin
                              </button>
                            </div>
                          </>,
                          document.body
                        )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {admins && !error && (
          <Pagination pagination={pagination} onPageChange={(next) => {
            requestSequence.current += 1;
            setActionMenu(null);
            setPage(next);
          }} />
        )}
      </section>

      {isModalOpen && (
        <Modal
          title="Add admin"
          onClose={() => {
            if (isSubmitting) return;
            setIsModalOpen(false);
            setFormError("");
          }}
          footer={
            <>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={isSubmitting}
                onClick={() => setIsModalOpen(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                form="create-admin-form"
                className="btn btn-primary"
                disabled={isSubmitting}
              >
                {isSubmitting ? "Creating…" : "Create admin"}
              </button>
            </>
          }
        >
          <form id="create-admin-form" className="form" onSubmit={handleSubmit} noValidate>
            <label className="field">
              <span>Full name</span>
              <input
                type="text"
                name="fullName"
                autoComplete="name"
                value={form.fullName}
                onChange={handleChange}
                disabled={isSubmitting}
                required
              />
            </label>
            <label className="field">
              <span>Email</span>
              <input
                type="email"
                name="email"
                autoComplete="email"
                value={form.email}
                onChange={handleChange}
                disabled={isSubmitting}
                required
              />
            </label>
            <label className="field">
              <span>Password</span>
              <input
                type="password"
                name="password"
                autoComplete="new-password"
                value={form.password}
                onChange={handleChange}
                disabled={isSubmitting}
                required
              />
            </label>
            <label className="field">
              <span>Confirm password</span>
              <input
                type="password"
                name="confirmPassword"
                autoComplete="new-password"
                value={form.confirmPassword}
                onChange={handleChange}
                disabled={isSubmitting}
                required
              />
            </label>
            <label className="field">
              <span>Access level</span>
              <select
                name="accessLevel"
                value={form.accessLevel}
                onChange={handleChange}
                disabled={isSubmitting}
              >
                <option value="standard">Standard Access</option>
                <option value="full">Full Access</option>
              </select>
            </label>
            <p className="muted small">
              Standard Access is the default. Full Access also allows managing other admin accounts.
            </p>
            {formError && <p className="form-error" role="alert">{formError}</p>}
          </form>
        </Modal>
      )}

      {accessAdmin && (
        <Modal
          title="Change admin access"
          onClose={closeAccessDialog}
          footer={
            <>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={isChangingAccess}
                onClick={closeAccessDialog}
              >
                Cancel
              </button>
              <button
                type="submit"
                form="change-admin-access-form"
                className="btn btn-primary"
                disabled={
                  isChangingAccess ||
                  selectedAccessLevel === accessAdmin.accessLevel
                }
              >
                {isChangingAccess ? "Updating…" : "Save changes"}
              </button>
            </>
          }
        >
          <form id="change-admin-access-form" className="form" onSubmit={handleAccessUpdate} noValidate>
            <p>
              Update access for <strong>{accessAdmin.fullName || accessAdmin.email}</strong>.
            </p>
            <label className="field">
              <span>Permission</span>
              <select
                value={selectedAccessLevel}
                onChange={(event) => setSelectedAccessLevel(event.target.value)}
                disabled={isChangingAccess}
              >
                <option value="standard">Standard Access</option>
                <option value="full">Full Access</option>
              </select>
            </label>
            <p className="muted small">
              {accessAdmin.accessLevel === "full"
                ? "Full Access allows this admin to create admins and change admin access levels."
                : "Standard Access keeps normal dashboard access but removes Admin Management privileges."}
            </p>
            {accessAdmin.accessLevel === "full" && (
              <p className="inline-note destructive-note">
                {accessAdmin.email === admin?.email
                  ? "You cannot remove your own Full Access."
                  : "This admin currently has Full Access."}
              </p>
            )}
            {accessError && <p className="form-error" role="alert">{accessError}</p>}
          </form>
        </Modal>
      )}

      {emailAdmin && (
        <Modal
          title="Edit admin email"
          onClose={closeEmailDialog}
          footer={
            <>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={isUpdatingEmail}
                onClick={closeEmailDialog}
              >
                Cancel
              </button>
              <button
                type="submit"
                form="update-admin-email-form"
                className="btn btn-primary"
                disabled={isUpdatingEmail}
              >
                {isUpdatingEmail ? "Sending…" : "Send verification"}
              </button>
            </>
          }
        >
          <form id="update-admin-email-form" className="form" onSubmit={handleEmailUpdate} noValidate>
            <label className="field">
              <span>New email address</span>
              <input
                type="email"
                autoFocus
                value={emailForm.email}
                onChange={(event) =>
                  setEmailForm((current) => ({ ...current, email: event.target.value }))
                }
                disabled={isUpdatingEmail}
                required
              />
            </label>
            <label className="field">
              <span>Current password</span>
              <input
                type="password"
                autoComplete="current-password"
                value={emailForm.password}
                onChange={(event) =>
                  setEmailForm((current) => ({ ...current, password: event.target.value }))
                }
                disabled={isUpdatingEmail}
                required
              />
            </label>
            {emailError && <p className="form-error" role="alert">{emailError}</p>}
          </form>
        </Modal>
      )}

      {deleteAdmin && (
        <Modal
          title="Deactivate admin"
          onClose={closeDeleteDialog}
          footer={
            <>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={isDeletingAdmin}
                onClick={closeDeleteDialog}
              >
                Cancel
              </button>
              <button
                type="submit"
                form="deactivate-admin-form"
                className="btn btn-danger"
                disabled={
                  isDeletingAdmin ||
                  deleteForm.confirmation !== "DELETE" ||
                  !deleteForm.password
                }
              >
                {isDeletingAdmin ? "Deactivating…" : "Deactivate admin"}
              </button>
            </>
          }
        >
          <form id="deactivate-admin-form" className="form" onSubmit={handleAdminDeactivation} noValidate>
            <p>
              Deactivate this admin account: <strong>{deleteAdmin.fullName || deleteAdmin.email}</strong>
            </p>
            <div className="inline-note destructive-note">
              This disables the admin’s dashboard access immediately. The last active Full Access account cannot be deactivated.
            </div>
            <label className="field">
              <span>Type DELETE to confirm</span>
              <input
                type="text"
                autoComplete="off"
                value={deleteForm.confirmation}
                onChange={(event) =>
                  setDeleteForm((current) => ({
                    ...current,
                    confirmation: event.target.value,
                  }))
                }
                disabled={isDeletingAdmin}
                required
              />
            </label>
            <label className="field">
              <span>Current password</span>
              <input
                type="password"
                autoComplete="current-password"
                value={deleteForm.password}
                onChange={(event) =>
                  setDeleteForm((current) => ({ ...current, password: event.target.value }))
                }
                disabled={isDeletingAdmin}
                required
              />
            </label>
            {deleteError && <p className="form-error" role="alert">{deleteError}</p>}
          </form>
        </Modal>
      )}
    </>
  );
};

export default SettingsAdminPage;
