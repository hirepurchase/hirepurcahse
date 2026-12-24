'use client';

import LoadingState from "@/components/shared/LoadingState";
import { useEffect, useState } from 'react';
import { Users as UsersIcon, Plus, Search, Edit, Lock, UserCheck, UserX, KeyRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import api from '@/lib/api';
import { formatDate } from '@/lib/utils';
import { useToast } from '@/hooks/useToast';

interface Role {
  id: string;
  name: string;
  description?: string;
}

interface AdminUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone?: string;
  isActive: boolean;
  role: {
    id: string;
    name: string;
  };
  createdAt: string;
}

/** A duty given to one user on top of their role. */
interface ExtraDuty {
  permission: string;
  label: string;
  fromRole: boolean;
}
const DUTY_HELP: Record<string, string> = {
  VERIFY_CUSTOMER: 'Lets this user be given agents on the Welcome Calls page: they call those agents’ new customers, verify them and approve the contracts.',
  MAKE_RECOVERY_CALLS: 'Gets an equal share of each morning’s recovery and reminder calls in their Call Queue, as customer service do.',
  SUPERVISE_RECOVERY_CALLS: 'Sees every caller’s calls for the day and the calls they log, and moves calls between callers (Call Assignments › Today’s calls). Makes no calls unless also given recovery calls.',
};

export default function UsersPage() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [showEditDialog, setShowEditDialog] = useState(false);
  // Welcome / activation calls, given to this user on top of their role.
  const [extras, setExtras] = useState<{ available: ExtraDuty[]; granted: string[]; initial: string[] } | null>(null);
  const [selectedUser, setSelectedUser] = useState<AdminUser | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
  });

  const [formData, setFormData] = useState({
    email: '',
    password: '',
    confirmPassword: '',
    firstName: '',
    lastName: '',
    phone: '',
    roleId: '',
  });

  const [editFormData, setEditFormData] = useState({
    firstName: '',
    lastName: '',
    phone: '',
    roleId: '',
    isActive: true,
  });

  // Agent assignments — the edited user is either a CSO (coverage) or a
  // cluster agent (supervision). Both use the same picker against parallel
  // endpoints; only a cluster agent is exclusive, hence the conflict fields.
  const [assignableAgents, setAssignableAgents] = useState<
    {
      id: string;
      firstName: string;
      lastName: string;
      email: string;
      role: string;
      assignedToOtherCluster?: boolean;
      currentClusterAgentName?: string | null;
    }[]
  >([]);
  const [assignedAgentIds, setAssignedAgentIds] = useState<Set<string>>(new Set());
  const [isLoadingAssignments, setIsLoadingAssignments] = useState(false);
  const [isSavingAssignments, setIsSavingAssignments] = useState(false);

  const [showResetPasswordDialog, setShowResetPasswordDialog] = useState(false);
  const [resetPasswordUser, setResetPasswordUser] = useState<AdminUser | null>(null);
  const [isResettingPassword, setIsResettingPassword] = useState(false);
  const [resetPasswordData, setResetPasswordData] = useState({
    newPassword: '',
    confirmPassword: '',
  });

  const { toast } = useToast();

  useEffect(() => {
    loadUsers();
    loadRoles();
  }, [search, roleFilter, statusFilter, pagination.page]);

  const loadUsers = async () => {
    try {
      setIsLoading(true);
      const params: Record<string, string> = {
        page: pagination.page.toString(),
        limit: pagination.limit.toString(),
      };
      if (search) params.search = search;
      if (roleFilter) params.roleId = roleFilter;
      if (statusFilter) params.isActive = statusFilter;

      const response = await api.get('/admin-users', { params });
      setUsers(response.data.users);
      setPagination(response.data.pagination);
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error.response?.data?.error || 'Failed to load users',
        variant: 'destructive',
      });
    } finally {
      setIsLoading(false);
    }
  };

  const loadRoles = async () => {
    try {
      const response = await api.get('/admin-users/roles');
      setRoles(response.data);
    } catch (error: any) {
      console.error('Failed to load roles:', error);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();

    if (formData.password !== formData.confirmPassword) {
      toast({
        title: 'Error',
        description: 'Passwords do not match',
        variant: 'destructive',
      });
      return;
    }

    if (formData.password.length < 8) {
      toast({
        title: 'Error',
        description: 'Password must be at least 8 characters',
        variant: 'destructive',
      });
      return;
    }

    setIsSubmitting(true);

    try {
      await api.post('/admin-users', {
        email: formData.email,
        password: formData.password,
        firstName: formData.firstName,
        lastName: formData.lastName,
        phone: formData.phone,
        roleId: formData.roleId,
      });

      toast({
        title: 'Success',
        description: 'User created successfully',
      });

      setShowCreateDialog(false);
      setFormData({
        email: '',
        password: '',
        confirmPassword: '',
        firstName: '',
        lastName: '',
        phone: '',
        roleId: '',
      });
      loadUsers();
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error.response?.data?.error || 'Failed to create user',
        variant: 'destructive',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEditUser = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!selectedUser) return;

    setIsSubmitting(true);

    try {
      await api.put(`/admin-users/${selectedUser.id}`, editFormData);
      // Sent as the whole set: the server replaces this user's extra duties with it.
      if (extras && [...extras.granted].sort().join() !== [...extras.initial].sort().join()) {
        await api.put(`/admin-users/${selectedUser.id}/extra-permissions`, { permissions: extras.granted });
      }

      toast({
        title: 'Success',
        description: 'User updated successfully',
      });

      setShowEditDialog(false);
      setSelectedUser(null);
      loadUsers();
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error.response?.data?.error || 'Failed to update user',
        variant: 'destructive',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const openResetPasswordDialog = (user: AdminUser) => {
    setResetPasswordUser(user);
    setResetPasswordData({ newPassword: '', confirmPassword: '' });
    setShowResetPasswordDialog(true);
  };

  const handleResetPassword = async () => {
    if (!resetPasswordUser) return;

    if (resetPasswordData.newPassword.length < 8) {
      toast({ title: 'Error', description: 'Password must be at least 8 characters', variant: 'destructive' });
      return;
    }
    if (resetPasswordData.newPassword !== resetPasswordData.confirmPassword) {
      toast({ title: 'Error', description: 'Passwords do not match', variant: 'destructive' });
      return;
    }

    setIsResettingPassword(true);
    try {
      const response = await api.put(`/auth/admin/users/${resetPasswordUser.id}/reset-password`, {
        newPassword: resetPasswordData.newPassword,
        confirmPassword: resetPasswordData.confirmPassword,
      });
      toast({ title: 'Success', description: response.data.message });
      setShowResetPasswordDialog(false);
    } catch (error: any) {
      toast({ title: 'Error', description: error.response?.data?.error || 'Failed to reset password', variant: 'destructive' });
    } finally {
      setIsResettingPassword(false);
    }
  };

  const loadAssignedAgents = async (userId: string, kind: 'CUSTOMER_SERVICE' | 'CLUSTER_AGENT') => {
    try {
      setIsLoadingAssignments(true);
      const path = kind === 'CLUSTER_AGENT' ? 'cluster-agents' : 'assigned-agents';
      const res = await api.get(`/admin-users/${userId}/${path}`);
      setAssignableAgents(res.data.availableAgents || []);
      setAssignedAgentIds(new Set<string>(res.data.assignedAgentIds || []));
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error.response?.data?.error || 'Failed to load assigned agents',
        variant: 'destructive',
      });
    } finally {
      setIsLoadingAssignments(false);
    }
  };

  const saveAssignedAgents = async () => {
    if (!selectedUser) return;
    const isCluster = selectedUser.role.name === 'CLUSTER_AGENT';
    try {
      setIsSavingAssignments(true);
      const path = isCluster ? 'cluster-agents' : 'assigned-agents';
      const res = await api.put(`/admin-users/${selectedUser.id}/${path}`, {
        agentIds: Array.from(assignedAgentIds),
      });
      toast({
        title: 'Success',
        description:
          res.data.count === 0
            ? isCluster
              ? 'All agents removed — this cluster agent now supervises nobody'
              : 'All agents unassigned — this officer will not see any customers or contracts'
            : `${res.data.count} agent${res.data.count === 1 ? '' : 's'} assigned`,
      });
      await loadAssignedAgents(selectedUser.id, isCluster ? 'CLUSTER_AGENT' : 'CUSTOMER_SERVICE');
    } catch (error: any) {
      // An agent reports to exactly one cluster agent; name the clash rather
      // than leaving the admin to guess which row was rejected.
      const conflicts = error.response?.data?.conflicts as
        | { agentName: string; currentClusterAgentName: string }[]
        | undefined;
      toast({
        title: 'Error',
        description: conflicts?.length
          ? conflicts.map((c) => `${c.agentName} already reports to ${c.currentClusterAgentName}`).join('; ')
          : error.response?.data?.error || 'Failed to update assigned agents',
        variant: 'destructive',
      });
    } finally {
      setIsSavingAssignments(false);
    }
  };

  const openEditDialog = (user: AdminUser) => {
    setSelectedUser(user);
    setEditFormData({
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phone || '',
      roleId: user.role.id,
      isActive: user.isActive,
    });
    setAssignableAgents([]);
    setAssignedAgentIds(new Set());
    setExtras(null);
    api
      .get(`/admin-users/${user.id}/extra-permissions`)
      .then(({ data }) => {
        const granted: string[] = data.granted || [];
        setExtras({ available: data.available || [], granted, initial: granted });
      })
      .catch(() => setExtras(null));
    if (user.role.name === 'CUSTOMER_SERVICE' || user.role.name === 'CLUSTER_AGENT') {
      loadAssignedAgents(user.id, user.role.name as 'CUSTOMER_SERVICE' | 'CLUSTER_AGENT');
    }
    setShowEditDialog(true);
  };

  const toggleUserStatus = async (user: AdminUser) => {
    try {
      await api.put(`/admin-users/${user.id}`, {
        isActive: !user.isActive,
      });

      toast({
        title: 'Success',
        description: `User ${!user.isActive ? 'activated' : 'deactivated'} successfully`,
      });

      loadUsers();
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error.response?.data?.error || 'Failed to update user status',
        variant: 'destructive',
      });
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between workspace-heading workspace-heading--settings">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">User Management</h1>
          <p className="text-sm text-gray-500 mt-0.5">Manage admin users and their roles</p>
        </div>
        <Button size="sm" onClick={() => setShowCreateDialog(true)}>
          <Plus className="h-4 w-4 sm:mr-2" />
          <span className="hidden sm:inline">Create User</span>
        </Button>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="pt-4 pb-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 workspace-filters">
            <div className="sm:col-span-2 lg:col-span-1">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                <Input aria-label="Search name or email"
                  placeholder="Search name or email…"
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPagination({ ...pagination, page: 1 }); }}
                  className="pl-10"
                />
              </div>
            </div>
            <div>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm"
                value={roleFilter}
                onChange={(e) => { setRoleFilter(e.target.value); setPagination({ ...pagination, page: 1 }); }}
              >
                <option value="">All Roles</option>
                {roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
              </select>
            </div>
            <div>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm"
                value={statusFilter}
                onChange={(e) => { setStatusFilter(e.target.value); setPagination({ ...pagination, page: 1 }); }}
              >
                <option value="">All Status</option>
                <option value="true">Active</option>
                <option value="false">Inactive</option>
              </select>
            </div>
            <div>
              <Button variant="outline" className="w-full" onClick={() => { setSearch(''); setRoleFilter(''); setStatusFilter(''); setPagination({ ...pagination, page: 1 }); }}>
                Clear Filters
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Users List */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <UsersIcon className="h-4 w-4" />
            Admin Users
            <span className="text-sm font-normal text-gray-400">({pagination.total})</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="flex justify-center items-center py-12">
              <LoadingState label="Loading staff accounts…" />
            </div>
          ) : users.length === 0 ? (
            <div className="text-center py-12 text-gray-500">
              <UsersIcon className="h-10 w-10 mx-auto mb-2 text-gray-300" />
              <p className="text-sm">No users found</p>
            </div>
          ) : (
            <>
              {/* ── Mobile card list ── */}
              <div className="sm:hidden divide-y divide-gray-100">
                {users.map((user) => (
                  <div key={user.id} className="px-4 py-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-gray-900 truncate">{user.firstName} {user.lastName}</p>
                        <p className="text-xs text-gray-500 truncate">{user.email}</p>
                        {user.phone && <p className="text-xs text-gray-400">{user.phone}</p>}
                        <div className="flex items-center gap-2 mt-1.5">
                          <Badge variant="outline" className="text-[10px]">{user.role.name}</Badge>
                          {user.isActive
                            ? <Badge variant="default" className="bg-green-600 text-[10px]">Active</Badge>
                            : <Badge variant="destructive" className="text-[10px]">Inactive</Badge>
                          }
                        </div>
                        <p className="text-[10px] text-gray-400 mt-1">{formatDate(user.createdAt)}</p>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <Button variant="ghost" size="sm" onClick={() => openEditDialog(user)} title="Edit user">
                          <Edit className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => openResetPasswordDialog(user)} title="Reset password" className="text-amber-600 hover:bg-amber-50">
                          <KeyRound className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => toggleUserStatus(user)} title={user.isActive ? 'Deactivate' : 'Activate'}>
                          {user.isActive ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* ── Desktop table ── */}
              <div className="hidden sm:block overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Phone</TableHead>
                      <TableHead>Role</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Created</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {users.map((user) => (
                      <TableRow key={user.id}>
                        <TableCell className="font-medium">{user.firstName} {user.lastName}</TableCell>
                        <TableCell>{user.email}</TableCell>
                        <TableCell>{user.phone || '-'}</TableCell>
                        <TableCell><Badge variant="outline">{user.role.name}</Badge></TableCell>
                        <TableCell>
                          {user.isActive
                            ? <Badge variant="default" className="bg-green-600">Active</Badge>
                            : <Badge variant="destructive">Inactive</Badge>}
                        </TableCell>
                        <TableCell className="text-sm text-gray-600">{formatDate(user.createdAt)}</TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-2">
                            <Button variant="outline" size="sm" onClick={() => openEditDialog(user)} title="Edit user">
                              <Edit className="h-4 w-4" />
                            </Button>
                            <Button variant="outline" size="sm" onClick={() => openResetPasswordDialog(user)} title="Reset password" className="text-amber-600 border-amber-300 hover:bg-amber-50">
                              <KeyRound className="h-4 w-4" />
                            </Button>
                            <Button variant="outline" size="sm" onClick={() => toggleUserStatus(user)} title={user.isActive ? 'Deactivate user' : 'Activate user'}>
                              {user.isActive ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Pagination */}
              {pagination.totalPages > 1 && (
                <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100">
                  <p className="text-xs text-gray-500">Page {pagination.page} of {pagination.totalPages}</p>
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" onClick={() => setPagination({ ...pagination, page: pagination.page - 1 })} disabled={pagination.page === 1}>Prev</Button>
                    <Button variant="outline" size="sm" onClick={() => setPagination({ ...pagination, page: pagination.page + 1 })} disabled={pagination.page === pagination.totalPages}>Next</Button>
                  </div>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* Create User Dialog */}
      <Dialog open={showCreateDialog} onOpenChange={setShowCreateDialog}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Create New User</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateUser} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="firstName">First Name *</Label>
                <Input
                  id="firstName"
                  value={formData.firstName}
                  onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                  required
                />
              </div>
              <div>
                <Label htmlFor="lastName">Last Name *</Label>
                <Input
                  id="lastName"
                  value={formData.lastName}
                  onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                  required
                />
              </div>
            </div>

            <div>
              <Label htmlFor="email">Email *</Label>
              <Input
                id="email"
                type="email"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                required
              />
            </div>

            <div>
              <Label htmlFor="phone">Phone</Label>
              <Input
                id="phone"
                type="tel"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
              />
            </div>

            <div>
              <Label htmlFor="roleId">Role *</Label>
              <select
                id="roleId"
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm"
                value={formData.roleId}
                onChange={(e) => setFormData({ ...formData, roleId: e.target.value })}
                required
              >
                <option value="">Select a role</option>
                {roles.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.name}
                    {role.description && ` - ${role.description}`}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="password">Password *</Label>
                <Input
                  id="password"
                  type="password"
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  required
                  minLength={8}
                />
                <p className="text-xs text-gray-500 mt-1">Minimum 8 characters</p>
              </div>
              <div>
                <Label htmlFor="confirmPassword">Confirm Password *</Label>
                <Input
                  id="confirmPassword"
                  type="password"
                  value={formData.confirmPassword}
                  onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
                  required
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowCreateDialog(false)}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? 'Creating...' : 'Create User'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit User Dialog */}
      <Dialog open={showEditDialog} onOpenChange={setShowEditDialog}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Edit User</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleEditUser} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="editFirstName">First Name *</Label>
                <Input
                  id="editFirstName"
                  value={editFormData.firstName}
                  onChange={(e) => setEditFormData({ ...editFormData, firstName: e.target.value })}
                  required
                />
              </div>
              <div>
                <Label htmlFor="editLastName">Last Name *</Label>
                <Input
                  id="editLastName"
                  value={editFormData.lastName}
                  onChange={(e) => setEditFormData({ ...editFormData, lastName: e.target.value })}
                  required
                />
              </div>
            </div>

            <div>
              <Label htmlFor="editPhone">Phone</Label>
              <Input
                id="editPhone"
                type="tel"
                value={editFormData.phone}
                onChange={(e) => setEditFormData({ ...editFormData, phone: e.target.value })}
              />
            </div>

            <div>
              <Label htmlFor="editRoleId">Role *</Label>
              <select
                id="editRoleId"
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm"
                value={editFormData.roleId}
                onChange={(e) => setEditFormData({ ...editFormData, roleId: e.target.value })}
                required
              >
                {roles.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="editIsActive"
                checked={editFormData.isActive}
                onChange={(e) => setEditFormData({ ...editFormData, isActive: e.target.checked })}
                className="h-4 w-4"
              />
              <Label htmlFor="editIsActive">Active</Label>
            </div>

            {extras && extras.available.length > 0 && (
              <div className="space-y-2.5 rounded-lg border border-indigo-100 bg-indigo-50/60 px-3 py-2.5">
                {extras.available.map((d) => (
                  <div key={d.permission} className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      id={`extra-${d.permission}`}
                      checked={d.fromRole || extras.granted.includes(d.permission)}
                      disabled={d.fromRole}
                      onChange={(e) =>
                        setExtras({
                          ...extras,
                          granted: e.target.checked
                            ? [...extras.granted.filter((p) => p !== d.permission), d.permission]
                            : extras.granted.filter((p) => p !== d.permission),
                        })
                      }
                      className="mt-0.5 h-4 w-4"
                    />
                    <div>
                      <Label htmlFor={`extra-${d.permission}`}>{d.label}</Label>
                      <p className="text-xs text-gray-600">{d.fromRole ? 'Already part of this user’s role.' : DUTY_HELP[d.permission] ?? ''}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {(selectedUser?.role.name === 'CUSTOMER_SERVICE' ||
              selectedUser?.role.name === 'CLUSTER_AGENT') && (
              <div className="border-t pt-4">
                <Label>
                  {selectedUser?.role.name === 'CLUSTER_AGENT' ? 'Supervised Agents' : 'Assigned Agents'}
                </Label>
                <p className="text-xs text-gray-500 mt-1 mb-2">
                  {selectedUser?.role.name === 'CLUSTER_AGENT'
                    ? 'This cluster agent supervises the agents selected here and sees their customers and contracts alongside their own. An agent reports to only one cluster agent.'
                    : 'This person makes the welcome calls for the agents selected here, and approves their contracts. An agent has one welcome-call person; to move agents between people use the Welcome Calls page.'}
                </p>

                {isLoadingAssignments ? (
                  <div className="flex justify-center py-6">
                    <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-600" />
                  </div>
                ) : assignableAgents.length === 0 ? (
                  <p className="text-sm text-gray-500 py-3 workspace-empty-message">No active agents available.</p>
                ) : (
                  <>
                    <div className="max-h-48 overflow-y-auto rounded-md border divide-y">
                      {assignableAgents.map((agent) => (
                        <label
                          key={agent.id}
                          className={`flex items-center gap-2 px-3 py-2 text-sm hover:bg-gray-50 ${
                            agent.assignedToOtherCluster ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                          }`}
                        >
                          <input
                            type="checkbox"
                            className="h-4 w-4"
                            disabled={agent.assignedToOtherCluster}
                            checked={assignedAgentIds.has(agent.id)}
                            onChange={(e) => {
                              const next = new Set(assignedAgentIds);
                              if (e.target.checked) next.add(agent.id);
                              else next.delete(agent.id);
                              setAssignedAgentIds(next);
                            }}
                          />
                          <span className="flex-1">
                            {agent.firstName} {agent.lastName}
                            <span className="text-gray-400"> · {agent.email}</span>
                            {agent.assignedToOtherCluster && (
                              <span className="block text-xs text-amber-600">
                                Reports to {agent.currentClusterAgentName}
                              </span>
                            )}
                          </span>
                          <span className="text-xs text-gray-400">{agent.role}</span>
                        </label>
                      ))}
                    </div>
                    <div className="flex items-center justify-between mt-2">
                      <span className="text-xs text-gray-500">
                        {assignedAgentIds.size} selected
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={saveAssignedAgents}
                        disabled={isSavingAssignments}
                      >
                        {isSavingAssignments ? 'Saving...' : 'Save Assignments'}
                      </Button>
                    </div>
                  </>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowEditDialog(false)}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? 'Updating...' : 'Update User'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      {/* Reset Password Dialog */}
      <Dialog open={showResetPasswordDialog} onOpenChange={(open) => { if (!isResettingPassword) setShowResetPasswordDialog(open); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-amber-500" />
              Reset Password — {resetPasswordUser?.firstName} {resetPasswordUser?.lastName}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-gray-500">
              Set a new password for <strong>{resetPasswordUser?.email}</strong>.
              The user will need to use this new password on their next login.
            </p>
            <div>
              <Label>New Password</Label>
              <input
                type="password"
                className="w-full mt-1 px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                value={resetPasswordData.newPassword}
                onChange={(e) => setResetPasswordData({ ...resetPasswordData, newPassword: e.target.value })}
                placeholder="Minimum 8 characters"
                autoComplete="new-password"
              />
            </div>
            <div>
              <Label>Confirm New Password</Label>
              <input
                type="password"
                className="w-full mt-1 px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                value={resetPasswordData.confirmPassword}
                onChange={(e) => setResetPasswordData({ ...resetPasswordData, confirmPassword: e.target.value })}
                placeholder="Repeat new password"
                autoComplete="new-password"
              />
              {resetPasswordData.confirmPassword && resetPasswordData.newPassword !== resetPasswordData.confirmPassword && (
                <p className="text-xs text-red-500 mt-1">Passwords do not match</p>
              )}
            </div>
            <div className="flex gap-3 pt-2">
              <Button
                onClick={handleResetPassword}
                disabled={isResettingPassword || !resetPasswordData.newPassword || resetPasswordData.newPassword !== resetPasswordData.confirmPassword}
                className="bg-amber-500 hover:bg-amber-600 text-white"
              >
                {isResettingPassword ? 'Resetting...' : 'Reset Password'}
              </Button>
              <Button variant="outline" onClick={() => setShowResetPasswordDialog(false)} disabled={isResettingPassword}>
                Cancel
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
