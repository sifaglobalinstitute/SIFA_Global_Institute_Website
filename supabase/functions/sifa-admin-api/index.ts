// SIFA staff-only workflow API. Deploy with Supabase CLI; never expose service role key to browsers.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const url = Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const allowedOrigins = [
  ...new Set([
    ...(Deno.env.get("SIFA_ALLOWED_ORIGINS") ?? "")
      .split(",")
      .map(v => v.trim())
      .filter(Boolean),

    "https://sifaglobalinstitute.pages.dev",
    "http://127.0.0.1:5500",
    "http://127.0.0.1:5501",
    "http://localhost:5501"
  ])
];

const base = { "Content-Type": "application/json", "Cache-Control": "no-store", "Vary": "Origin" };
function response(status:number, body:Record<string,unknown>, origin:string|null) {
  return new Response(JSON.stringify(body), {status, headers:{...base, ...(origin && allowedOrigins.includes(origin) ? {"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS"}: {})}});
}
const clean=(v:unknown,n=1000)=>typeof v === "string" ? v.trim().slice(0,n) : "";
const OWNER_EMAIL = "sifaglobalinstitute12@gmail.com";
const ACCESS_MODEL_VERSION = 2;
// Public invitation acceptance route. Add this exact URL to Supabase Auth redirect URLs.
const STAFF_INVITE_REDIRECT_URL = Deno.env.get("SIFA_STAFF_INVITE_REDIRECT_URL") || "https://sifaglobalinstitute.pages.dev/staff-invitation.html";
Deno.serve(async req => {
  const origin=req.headers.get("origin");
  if(req.method==="OPTIONS") return origin && allowedOrigins.includes(origin) ? new Response(null,{status:204,headers:{...base,"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS"}}) : new Response(null,{status:403,headers:base});
  if(req.method!=="POST") return response(405,{error:"Method not allowed."},origin);
  if(!origin || !allowedOrigins.includes(origin)) return response(403,{error:"Origin not allowed."},origin);
  if(!url || !serviceKey) return response(503,{error:"Service not configured."},origin);
  const token=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
  if(!token) return response(401,{error:"Sign in with an authorized SIFA staff account."},origin);
  const admin=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:userData,error:userError}=await admin.auth.getUser(token);
  if(userError || !userData.user) return response(401,{error:"Your session is invalid or expired. Sign in again."},origin);
  const userId=userData.user.id;
  let body:Record<string,unknown>;
  try { body=await req.json(); } catch { return response(400,{error:"Invalid request."},origin); }
  const action=clean(body.action,80);
  const verifiedEmail=clean(userData.user.email,254).toLowerCase();
  const emailIsOwner=verifiedEmail===OWNER_EMAIL;

  // Invitation acceptance is the only route available to a signed-in user
  // whose staff role is still pending. It cannot grant owner status.
  if(action==="get_staff_invitation_status" || action==="accept_staff_invitation") {
    const authUser=userData.user;
    const appMetadata=authUser.app_metadata||{};
    if(!authUser.email_confirmed_at) {
      return response(403,{error:"Confirm your email using the SIFA invitation link before continuing."},origin);
    }
    if(appMetadata.sifa_staff_invitation_pending!==true) {
      return response(403,{error:"There is no pending SIFA staff invitation for this account. Contact the SIFA owner."},origin);
    }
    try {
      const {data:pendingRole,error:pendingRoleError}=await admin.from("sifa_staff_roles")
        .select("user_id,role,active,is_owner,permissions,position_title")
        .eq("user_id",userId).maybeSingle();
      if(pendingRoleError) throw pendingRoleError;
      if(!pendingRole || pendingRole.is_owner===true || emailIsOwner) {
        return response(403,{error:"This account does not have an eligible SIFA staff invitation."},origin);
      }
      const assignedPermissions=Array.isArray(pendingRole.permissions)?pendingRole.permissions:[];
      if(assignedPermissions.length===0) {
        return response(409,{error:"Your invitation does not yet have any assigned responsibilities. Please contact the SIFA owner."},origin);
      }
      const requiresPassword=appMetadata.sifa_staff_invitation_requires_password===true && pendingRole.active!==true;
      if(action==="get_staff_invitation_status") {
        return response(200,{
          pending:true,
          active:pendingRole.active===true,
          requires_password:requiresPassword,
          email:verifiedEmail,
          role:pendingRole.role,
          position_title:clean(pendingRole.position_title,120),
          permissions:Array.isArray(pendingRole.permissions)?pendingRole.permissions:[]
        },origin);
      }

      if(requiresPassword) {
        const password=typeof body.password==="string"?body.password:"";
        const passwordBytes=new TextEncoder().encode(password).length;
        if(password.length<12 || passwordBytes>72) {
          return response(400,{error:"Choose a password with at least 12 characters and no more than 72 UTF-8 bytes."},origin);
        }
        const {error:passwordError}=await admin.auth.admin.updateUserById(userId,{password});
        if(passwordError) {
          console.error("SIFA invitation password setup failed:",passwordError.message);
          return response(400,{error:"The password could not be saved. Please try again."},origin);
        }
      }

      let activatedRole=pendingRole;
      if(pendingRole.active!==true) {
        const {data:updatedRole,error:activateError}=await admin.from("sifa_staff_roles")
          .update({active:true}).eq("user_id",userId).eq("active",false)
          .eq("is_owner",false)
          .select("user_id,role,active,is_owner,permissions,position_title").single();
        if(activateError) throw activateError;
        activatedRole=updatedRole;
      }

      const nextAppMetadata={
        ...appMetadata,
        sifa_staff_invitation_pending:false,
        sifa_staff_invitation_requires_password:false,
        sifa_staff_invitation_accepted_at:new Date().toISOString()
      };
      const {error:metadataError}=await admin.auth.admin.updateUserById(userId,{app_metadata:nextAppMetadata});
      if(metadataError) {
        console.error("SIFA invitation metadata finalization failed:",metadataError.message);
        return response(503,{error:"Your staff access was activated, but final account setup could not be completed. Please retry this page or contact the SIFA owner."},origin);
      }
      const {error:auditError}=await admin.from("sifa_audit_log").insert({
        actor_user_id:userId,
        action:"staff_invitation_accepted",
        entity_type:"staff_role",
        entity_id:userId,
        before_data:null,
        after_data:{email:verifiedEmail,role:activatedRole.role,active:true,permissions:activatedRole.permissions||[],position_title:activatedRole.position_title||null},
        reason:"Staff member confirmed the SIFA invitation and completed account setup"
      });
      if(auditError) console.error("SIFA invitation acceptance audit failed:",auditError.message);
      return response(200,{
        ok:true,
        active:true,
        message:"Your SIFA staff invitation has been accepted. Your assigned access is now active."
      },origin);
    } catch(error) {
      console.error("SIFA staff invitation acceptance failed:",error instanceof Error?error.message:error);
      return response(503,{error:"We could not complete your SIFA invitation. Please try again or contact the SIFA owner."},origin);
    }
  }

  const {data:role,error:roleError}=await admin.from("sifa_staff_roles")
    .select("role,active,is_owner,permissions,position_title")
    .eq("user_id",userId).eq("active",true).maybeSingle();
  if(roleError) {
    const message=String(roleError.message||"");
    if(roleError.code==="42703" || /is_owner|permissions|position_title/i.test(message)) {
      return response(503,{error:"The SIFA staff-permissions database migration is not installed yet. Do not use this console until the migration and updated Edge Functions are deployed."},origin);
    }
    return response(503,{error:"Staff role verification is temporarily unavailable."},origin);
  }
  if(!role) return response(403,{error:"This account has no active SIFA staff role."},origin);
  const ownerFlag=role.is_owner===true;
  if(emailIsOwner!==ownerFlag) {
    console.error("SIFA owner identity and protected owner flag do not match.",{userId});
    return response(503,{error:"SIFA owner access is not correctly initialized. Verify the owner email and apply the staff-permissions migration. No limited staff access will be shown for the owner account."},origin);
  }
  const isOwner = emailIsOwner && ownerFlag;
  const staffPermissions = Array.isArray(role.permissions)
    ? role.permissions.filter((value: unknown): value is string => typeof value === "string")
    : [];
  const hasPermission = (permission: string) =>
    isOwner || staffPermissions.includes(permission);
  const allowedPermissionKeys = [
    "admissions", "scholarships", "students", "certificates",
    "payments", "finance", "classroom"
  ];
  const allowedStaffRoles = [
    "administrator", "coordinator", "finance_reviewer", "instructor"
  ];

const audit = async (
  actionName: string,
  type: string,
  id: string | null,
  after: unknown,
  reason: string | null = null
) => {
  const { error } = await admin
    .from("sifa_audit_log")
    .insert({
      actor_user_id: userId,
      action: actionName,
      entity_type: type,
      entity_id: id,
      before_data: null,
      after_data: after ?? null,
      reason
    });

  if (error) {
    console.error("SIFA audit logging failed:", error.message);
    return false;
  }
  return true;
};

  try {
    if(action==="whoami") return response(200,{
      role:role.role,
      active:role.active,
      is_owner:isOwner,
      permissions:isOwner?allowedPermissionKeys:staffPermissions,
      position_title:clean(role.position_title,120),
      access_model_version:ACCESS_MODEL_VERSION,
      full_name:clean(userData.user.user_metadata?.full_name || userData.user.user_metadata?.name,160)
    },origin);

    // Owner-only team administration. The browser can never set is_owner.
    if(action==="list_staff_members") {
      if(!isOwner) return response(403,{error:"Only the SIFA owner can manage staff accounts."},origin);
      const {data:members,error:membersError}=await admin
        .from("sifa_staff_roles")
        .select("user_id,role,active,permissions,position_title,is_owner,created_at")
        .order("created_at",{ascending:true})
        .limit(200);
      if(membersError) throw membersError;
      const items=await Promise.all((members||[]).map(async (member:any)=>{
        const {data:userResult,error:userLookupError}=await admin.auth.admin.getUserById(member.user_id);
        if(userLookupError || !userResult?.user) return null;
        const authUser=userResult.user;
        let memberActive=member.active===true;
        let invitationPending=authUser.app_metadata?.sifa_staff_invitation_pending===true;
        let requiresPassword=authUser.app_metadata?.sifa_staff_invitation_requires_password===true;
        // Repair accounts created by the previous flow: an unconfirmed email
        // must never retain active SIFA staff access.
        if(!authUser.email_confirmed_at && !member.is_owner) {
          if(memberActive) {
            const {error:deactivateError}=await admin.from("sifa_staff_roles")
              .update({active:false}).eq("user_id",member.user_id).eq("is_owner",false);
            if(deactivateError) throw deactivateError;
          }
          memberActive=false;
          if(!invitationPending) {
            const {error:pendingError}=await admin.auth.admin.updateUserById(member.user_id,{
              app_metadata:{...(authUser.app_metadata||{}),sifa_staff_invitation_pending:true,sifa_staff_invitation_requires_password:true}
            });
            if(pendingError) throw pendingError;
            invitationPending=true;
            requiresPassword=true;
          }
        }
        const {data:photo}=await admin.storage.from("sifa-staff-photos")
          .createSignedUrl(`${member.user_id}/avatar.jpg`,300);
        return {
          user_id:member.user_id,
          email:authUser.email||"",
          full_name:clean(authUser.user_metadata?.full_name||authUser.user_metadata?.name,160),
          role:member.role,
          position_title:clean(member.position_title,120),
          active:memberActive,
          invitation_pending:invitationPending && memberActive===false,
          invitation_requires_password:requiresPassword,
          is_owner:member.is_owner===true,
          permissions:Array.isArray(member.permissions)?member.permissions:[],
          created_at:member.created_at,
          photo_url:photo?.signedUrl||null
        };
      }));
      return response(200,{items:items.filter(Boolean)},origin);
    }

    if(action==="list_removed_staff") {
      if(!isOwner) return response(403,{error:"Only the SIFA owner can view removed staff accounts."},origin);
      const {data:events,error:eventsError}=await admin
        .from("sifa_audit_log")
        .select("id,actor_user_id,action,entity_id,after_data,reason,created_at")
        .eq("entity_type","staff_role")
        .eq("action","staff_access_removed")
        .order("created_at",{ascending:false})
        .limit(200);
      if(eventsError) throw eventsError;
      const removedIds=[...new Set<string>((events||[]).map((event:any)=>String(event.entity_id||"")).filter((id:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)))];
      const permanentlyDeletedIds=new Set<string>();
      if(removedIds.length){
        const {data:deletedEvents,error:deletedEventsError}=await admin.from("sifa_audit_log")
          .select("entity_id").eq("entity_type","staff_role")
          .eq("action","staff_account_permanently_deleted").in("entity_id",removedIds);
        if(deletedEventsError) throw deletedEventsError;
        for(const event of deletedEvents||[])permanentlyDeletedIds.add(String(event.entity_id||""));
      }
      const currentIds=new Set<string>();
      if(removedIds.length){
        const {data:currentRoles,error:currentRolesError}=await admin.from("sifa_staff_roles")
          .select("user_id").in("user_id",removedIds);
        if(currentRolesError) throw currentRolesError;
        for(const role of currentRoles||[])currentIds.add(String(role.user_id));
      }
      const actorIds=[...new Set<string>((events||[]).map((event:any)=>String(event.actor_user_id||"")).filter((id:string)=>id.length>0))];
      const targetIds=[...new Set<string>((events||[]).map((event:any)=>String(event.entity_id||"")).filter((id:string)=>id.length>0&&!currentIds.has(id)&&!permanentlyDeletedIds.has(id)))];
      const profileIds=[...new Set<string>([...actorIds,...targetIds])];
      const profiles=new Map<string,any>();
      const missingTargetIds=new Set<string>();
      await Promise.all(profileIds.map(async (profileId:string)=>{
        const {data:profileResult,error:profileError}=await admin.auth.admin.getUserById(profileId);
        if(profileResult?.user)profiles.set(profileId,profileResult.user);
        else if(targetIds.includes(profileId) && profileError &&
          (profileError.status===404 || profileError.code==="user_not_found" || /user not found|not found/i.test(String(profileError.message||"")))) {
          missingTargetIds.add(profileId);
        } else if(profileError) {
          throw profileError;
        }
      }));
      const seen=new Set<string>();
      const items:any[]=[];
      for(const event of events||[]){
        const userId=String(event.entity_id||"");
        if(!userId||currentIds.has(userId)||permanentlyDeletedIds.has(userId)||missingTargetIds.has(userId)||seen.has(userId))continue;
        seen.add(userId);
        const data=event.after_data&&typeof event.after_data==="object"?event.after_data:{};
        const targetUser=profiles.get(userId);
        const actorUser=profiles.get(String(event.actor_user_id||""));
        const {data:photo}=await admin.storage.from("sifa-staff-photos").createSignedUrl(`${userId}/avatar.jpg`,300);
        items.push({
          id:event.id,
          user_id:userId,
          email:clean(data.email,254)||clean(targetUser?.email,254),
          full_name:clean(data.full_name,160)||clean(targetUser?.user_metadata?.full_name||targetUser?.user_metadata?.name,160),
          role:clean(data.role,40),
          position_title:clean(data.position_title,120),
          permissions:Array.isArray(data.permissions)?data.permissions.filter((p:unknown)=>typeof p==="string"&&allowedPermissionKeys.includes(p as string)):[],
          removed_by:clean(actorUser?.user_metadata?.full_name||actorUser?.user_metadata?.name||actorUser?.email,160)||"SIFA owner",
          photo_url:photo?.signedUrl||null,
          reason:clean(event.reason,500),
          removed_at:event.created_at,
          status:"removed"
        });
      }
      return response(200,{items},origin);
    }

    if(action==="list_staff_activity") {
      if(!isOwner) return response(403,{error:"Only the SIFA owner can view staff access activity."},origin);
      const {data:events,error:eventsError}=await admin
        .from("sifa_audit_log")
        .select("id,actor_user_id,action,entity_type,entity_id,after_data,reason,created_at")
        .eq("entity_type","staff_role")
        .order("created_at",{ascending:false})
        .limit(100);
      if(eventsError) throw eventsError;
      const actorIds:string[]=[...new Set<string>((events||[]).map((event:any)=>String(event.actor_user_id||"")).filter((id:string)=>id.length>0))];
      const targetIds:string[]=[...new Set<string>((events||[]).map((event:any)=>String(event.entity_id||"")).filter((id:string)=>id.length>0))];
      const profileIds=[...new Set<string>([...actorIds,...targetIds])];
      const profiles=new Map<string,any>();
      await Promise.all(profileIds.map(async (profileId:string)=>{
        const {data:profileResult}=await admin.auth.admin.getUserById(profileId);
        if(profileResult?.user)profiles.set(profileId,profileResult.user);
      }));
      const items=(events||[]).map((event:any)=>{
        const data=event.after_data&&typeof event.after_data==="object"?event.after_data:{};
        const action=clean(event.action,80);
        const targetUser=profiles.get(String(event.entity_id||""));
        const actorUser=profiles.get(String(event.actor_user_id||""));
        let active=data.active===true;
        let invitationPending=data.invitation_pending===true;
        // Older invitation audit rows sometimes omitted their pending flag or
        // stored an incorrect active value. The action itself is authoritative.
        if(action==="staff_invited") { active=false; invitationPending=true; }
        else if(action==="staff_invitation_accepted" || action==="staff_access_reactivated") { active=true; invitationPending=false; }
        else if(action==="staff_access_removed" || action==="staff_access_deactivated") { active=false; invitationPending=false; }
        return {
          id:event.id,
          user_id:String(event.entity_id||""),
          action,
          target_email:clean(data.email,254)||clean(targetUser?.email,254),
          full_name:clean(data.full_name,160)||clean(targetUser?.user_metadata?.full_name||targetUser?.user_metadata?.name,160),
          role:clean(data.role,40),
          position_title:clean(data.position_title,120),
          active,
          invitation_pending:invitationPending,
          permissions:Array.isArray(data.permissions)?data.permissions.filter((p:unknown)=>typeof p==="string"&&allowedPermissionKeys.includes(p as string)):[],
          actor_name:clean(data.actor_name_snapshot,160)||clean(actorUser?.user_metadata?.full_name||actorUser?.user_metadata?.name||actorUser?.email,160)||"Former SIFA staff member",
          reason:clean(event.reason,500),
          created_at:event.created_at
        };
      });
      return response(200,{items},origin);
    }


    if(action==="remove_staff_member") {
      if(!isOwner) return response(403,{error:"Only the SIFA owner can remove staff accounts."},origin);
      const targetId=clean(body.user_id,80);
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetId)) {
        return response(400,{error:"A valid staff account ID is required."},origin);
      }
      if(targetId===userId) return response(403,{error:"The protected owner account cannot be removed."},origin);
      const {data:targetRole,error:targetRoleError}=await admin.from("sifa_staff_roles")
        .select("user_id,role,active,permissions,position_title,is_owner")
        .eq("user_id",targetId).maybeSingle();
      if(targetRoleError) throw targetRoleError;
      if(!targetRole) return response(404,{error:"This staff account is no longer in the SIFA team."},origin);
      if(targetRole.is_owner===true) return response(403,{error:"The protected owner account cannot be removed."},origin);

      const {data:targetUserResult,error:targetUserError}=await admin.auth.admin.getUserById(targetId);
      if(targetUserError || !targetUserResult?.user) {
        return response(404,{error:"The staff login could not be found. No team record was removed."},origin);
      }
      const targetUser=targetUserResult.user;
      const email=clean(targetUser.email,254).toLowerCase();
      const fullName=clean(targetUser.user_metadata?.full_name||targetUser.user_metadata?.name,160);

      const {data:removedRole,error:removeError}=await admin.from("sifa_staff_roles")
        .delete().eq("user_id",targetId).eq("is_owner",false)
        .select("user_id").maybeSingle();
      if(removeError) throw removeError;
      if(!removedRole) return response(409,{error:"The staff record was not removed. Refresh the team list and try again."},origin);

      const auditSaved=await audit(
        "staff_access_removed",
        "staff_role",
        targetId,
        {
          email,
          full_name:fullName,
          role:targetRole.role,
          active:false,
          permissions:Array.isArray(targetRole.permissions)?targetRole.permissions:[],
          position_title:clean(targetRole.position_title,120)
        },
        "Staff account removed from the SIFA team by the owner"
      );

      return response(200,{
        ok:true,
        audit_saved:auditSaved,
        message:auditSaved
          ? "Staff member removed from the SIFA team. Their staff access is revoked; their login and student records remain intact."
          : "Staff member removed and staff access revoked. Warning: the activity record could not be saved; check the audit log."
      },origin);
    }

    if(action==="permanently_delete_staff_account" || action==="permanently_delete_removed_staff_account") {
      if(!isOwner) return response(403,{error:"Only the SIFA owner can permanently delete staff logins or cancel pending invitations."},origin);
      const targetId=clean(body.user_id,80);
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetId)) {
        return response(400,{error:"A valid SIFA staff account ID is required."},origin);
      }
      if(targetId===userId) return response(403,{error:"The protected SIFA owner login cannot be deleted."},origin);

      const {data:currentRole,error:currentRoleError}=await admin.from("sifa_staff_roles")
        .select("user_id,is_owner,active,role,permissions,position_title,created_at")
        .eq("user_id",targetId).maybeSingle();
      if(currentRoleError) throw currentRoleError;
      if(currentRole?.is_owner===true) return response(403,{error:"The protected SIFA owner account cannot be deleted."},origin);

      const {data:targetUserResult,error:targetUserError}=await admin.auth.admin.getUserById(targetId);
      const userNotFound=Boolean(targetUserError && (
        targetUserError.status===404 || targetUserError.code==="user_not_found" ||
        /user not found|not found/i.test(String(targetUserError.message||""))
      ));
      if(targetUserError && !userNotFound) {
        console.error("SIFA permanent-delete account lookup failed:",targetUserError.message);
        return response(503,{error:"SIFA could not verify this login. No account was deleted. Please try again."},origin);
      }
      const targetUser=targetUserResult?.user||null;
      const {data:historyEvents,error:historyError}=await admin.from("sifa_audit_log")
        .select("id,action,after_data,created_at")
        .eq("entity_type","staff_role").eq("entity_id",targetId)
        .order("created_at",{ascending:false}).limit(1000);
      if(historyError) throw historyError;
      const staffHistoryActions=[
        "staff_invited","staff_invitation_accepted","staff_access_updated",
        "staff_access_deactivated","staff_access_reactivated","staff_access_removed",
        "staff_account_permanently_deleted"
      ];
      const knownStaff=Boolean(currentRole) || targetUser?.app_metadata?.sifa_staff_invitation_pending===true ||
        (historyEvents||[]).some((event:any)=>staffHistoryActions.includes(String(event.action||"")));
      if(!knownStaff) return response(404,{error:"This login is not registered as a SIFA staff account, pending invitation or removed staff account."},origin);

      const latestStaffEvent=(historyEvents||[]).find((event:any)=>staffHistoryActions.includes(String(event.action||"")));
      const eventData=latestStaffEvent?.after_data&&typeof latestStaffEvent.after_data==="object"?latestStaffEvent.after_data:{};
      const email=clean(targetUser?.email,254).toLowerCase()||clean(eventData.email,254).toLowerCase();
      if(email===OWNER_EMAIL) return response(403,{error:"The protected SIFA owner login cannot be deleted."},origin);
      const fullName=clean(targetUser?.user_metadata?.full_name||targetUser?.user_metadata?.name,160)||clean(eventData.full_name,160);
      const invitationPending=targetUser?.app_metadata?.sifa_staff_invitation_pending===true;
      const previousStatus=invitationPending?"pending":currentRole?.active===true?"active":currentRole?"inactive":"removed";

      // Protect institutional records. Deleting a staff login must never erase a student's
      // applications, enrollments, receipts or classroom materials.
      const protectedReferences=[
        {table:"applications",column:"user_id",label:"legacy student applications"},
        {table:"sifa_public_applications",column:"linked_user_id",label:"linked public applications"},
        {table:"sifa_enrollments",column:"student_user_id",label:"student enrollments"},
        {table:"sifa_payment_receipts",column:"student_user_id",label:"payment receipts"},
        {table:"sifa_learning_materials",column:"created_by",label:"classroom learning materials"}
      ];
      const linkedRecords:string[]=[];
      for(const reference of protectedReferences){
        const {data:linked,error:linkedError}=await admin.from(reference.table)
          .select("id").eq(reference.column,targetId).limit(1);
        if(linkedError) {
          console.error("SIFA permanent-delete safety check failed:",reference.table,linkedError.message);
          return response(503,{error:"SIFA could not verify all student, payment and classroom records. No login was deleted. Please try again later."},origin);
        }
        if(linked&&linked.length)linkedRecords.push(reference.label);
      }
      if(linkedRecords.length) {
        return response(409,{error:"Permanent deletion is blocked because this account is still linked to "+linkedRecords.join(", ")+". Its staff access can be removed, but these institutional records must be safely reassigned or archived first."},origin);
      }

      // Delete the Supabase Auth user. This cancels pending invitations and invalidates sessions.
      // A missing Auth user is allowed here so a previous interrupted cleanup can be completed.
      if(targetUser) {
        const {error:deleteError}=await admin.auth.admin.deleteUser(targetId);
        if(deleteError) {
          console.error("SIFA permanent staff login deletion failed:",deleteError.message);
          return response(409,{error:"Supabase could not permanently delete this login. No completion was confirmed. Check linked records and try again."},origin);
        }
      }

      // Remove any orphaned staff role and profile photo.
      const {error:roleCleanupError}=await admin.from("sifa_staff_roles")
        .delete().eq("user_id",targetId).eq("is_owner",false);
      if(roleCleanupError) {
        console.error("SIFA permanent-delete staff-role cleanup failed:",roleCleanupError.message);
        return response(503,{error:"The login was deleted, but its remaining staff-role record could not be cleared. Retry Delete permanently to finish cleanup."},origin);
      }
      try {
        const {error:photoError}=await admin.storage.from("sifa-staff-photos").remove([`${targetId}/avatar.jpg`]);
        if(photoError) console.warn("SIFA staff photo cleanup skipped:",photoError.message);
      } catch(error) { console.warn("SIFA staff photo cleanup skipped:",error); }

      // The owner explicitly requested a clean staff directory and activity list.
      // Remove all staff-role events where this account was the subject or actor.
      // No new deletion event is written, so the deleted account cannot reappear in either list.
      const {error:subjectActivityError}=await admin.from("sifa_audit_log").delete()
        .eq("entity_type","staff_role").eq("entity_id",targetId);
      if(subjectActivityError) {
        console.error("SIFA staff activity subject cleanup failed:",subjectActivityError.message);
        return response(503,{error:"The login was deleted, but its staff-access activity entries could not all be cleared. Retry Delete permanently to finish cleanup."},origin);
      }
      const {error:actorActivityError}=await admin.from("sifa_audit_log").delete()
        .eq("entity_type","staff_role").eq("actor_user_id",targetId);
      if(actorActivityError) {
        console.error("SIFA staff activity actor cleanup failed:",actorActivityError.message);
        return response(503,{error:"The login was deleted, but some staff activity entries created by this account could not be cleared. Retry Delete permanently to finish cleanup."},origin);
      }

      return response(200,{
        ok:true,
        login_deleted:Boolean(targetUser),
        activity_removed:true,
        message:"The "+previousStatus+" SIFA account, pending invitation, staff profile, photo and all staff-access activity entries linked to this account have been permanently deleted. Student, payment and classroom records were not deleted."
      },origin);
    }

    if(action==="save_staff_member") {
      if(!isOwner) return response(403,{error:"Only the SIFA owner can manage staff accounts."},origin);
      const email=clean(body.email,254).toLowerCase();
      const fullName=clean(body.full_name,160);
      const positionTitle=clean(body.position_title,120);
      const staffRole=clean(body.role,40);
      const activeRequested=body.active===true;
      const rawPermissions=body.permissions;
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || fullName.length<2 ||
         !allowedStaffRoles.includes(staffRole) || typeof body.active!=="boolean" ||
         !Array.isArray(rawPermissions) ||
         rawPermissions.some((p:unknown)=>typeof p!=="string" || !allowedPermissionKeys.includes(p))) {
        return response(400,{error:"Enter a valid name, email, staff role and permission selection."},origin);
      }
      const permissions=[...new Set(rawPermissions as string[])];
      const requestedUserId=clean(body.user_id,80);
      if(!requestedUserId && permissions.length===0) {
        return response(400,{error:"Assign at least one responsibility before sending a staff invitation."},origin);
      }
      let targetUser:any=null;
      if(requestedUserId) {
        const {data:userResult,error:userError}=await admin.auth.admin.getUserById(requestedUserId);
        if(userError || !userResult?.user) return response(404,{error:"Staff account not found."},origin);
        targetUser=userResult.user;
        if((targetUser.email||"").toLowerCase()!==email) return response(400,{error:"The email does not match this staff account."},origin);
      } else {
        for(let page=1;page<=10 && !targetUser;page++) {
          const {data:list,error:listError}=await admin.auth.admin.listUsers({page,perPage:1000});
          if(listError) throw listError;
          targetUser=(list.users||[]).find((candidate:any)=>(candidate.email||"").toLowerCase()===email)||null;
          if((list.users||[]).length<1000) break;
        }
      }

      let invitationSent=false;
      let invitationMethod="";
      let requiresPassword=false;
      if(!targetUser) {
        const {data:inviteData,error:inviteError}=await admin.auth.admin.inviteUserByEmail(email,{
          data:{full_name:fullName,name:fullName},
          redirectTo:STAFF_INVITE_REDIRECT_URL
        });
        if(inviteError || !inviteData?.user) {
          console.error("SIFA staff invitation failed:",inviteError?.message||"No invited user returned");
          return response(409,{error:"The invitation could not be created. Check the email address and Supabase email settings."},origin);
        }
        targetUser=inviteData.user;
        invitationSent=true;
        invitationMethod="email_invitation";
        requiresPassword=true;
      }

      const {data:prior,error:priorError}=await admin.from("sifa_staff_roles")
        .select("is_owner,role,active,permissions,position_title")
        .eq("user_id",targetUser.id).maybeSingle();
      if(priorError) throw priorError;
      if(prior?.is_owner===true) return response(403,{error:"The owner account is protected and cannot be changed here."},origin);

      const alreadyPending=targetUser.app_metadata?.sifa_staff_invitation_pending===true;
      const isNewStaffInvite=!prior;
      if(isNewStaffInvite && !invitationSent) {
        invitationSent=true;
        invitationMethod="existing_account_sign_in_link";
        requiresPassword=!Boolean(targetUser.email_confirmed_at);
      }
      const pendingInvitation=isNewStaffInvite || alreadyPending;
      if(pendingInvitation && activeRequested && !isNewStaffInvite) {
        return response(409,{error:"This invitation is still awaiting acceptance. The recipient must complete the invitation before SIFA staff access can be activated."},origin);
      }
      if((pendingInvitation || activeRequested) && permissions.length===0) {
        return response(400,{error:"Assign at least one responsibility before inviting or activating this staff member."},origin);
      }

      const existingMetadata=targetUser.user_metadata||{};
      const existingAppMetadata=targetUser.app_metadata||{};
      const nextAppMetadata=pendingInvitation?{
        ...existingAppMetadata,
        sifa_staff_invitation_pending:true,
        sifa_staff_invitation_requires_password:requiresPassword || existingAppMetadata.sifa_staff_invitation_requires_password===true
      }:existingAppMetadata;
      const {data:updatedUser,error:updateUserError}=await admin.auth.admin.updateUserById(targetUser.id,{
        user_metadata:{...existingMetadata,full_name:fullName,name:fullName},
        ...(pendingInvitation?{app_metadata:nextAppMetadata}:{})
      });
      if(updateUserError) throw updateUserError;
      targetUser=updatedUser.user;

      const effectiveActive=pendingInvitation?false:activeRequested;
      const staffValues={
        role:staffRole,
        active:effectiveActive,
        permissions,
        permissions_initialized:true,
        position_title:positionTitle||null
      };
      const savedResult=prior
        ? await admin.from("sifa_staff_roles").update(staffValues).eq("user_id",targetUser.id)
            .select("user_id,role,active,permissions,position_title").single()
        : await admin.from("sifa_staff_roles").insert({
            user_id:targetUser.id,...staffValues,created_by:userId
          }).select("user_id,role,active,permissions,position_title").single();
      const {data:saved,error:saveError}=savedResult;
      if(saveError) throw saveError;

      // Existing Supabase users receive a sign-in link to accept the new staff role.
      // The role stays inactive until the invitation acceptance endpoint is completed.
      if(invitationSent && invitationMethod!=="email_invitation") {
        const anonKey=Deno.env.get("SUPABASE_ANON_KEY")||"";
        if(!anonKey) return response(503,{error:"The sign-in invitation service is not configured. The staff role remains pending and inactive."},origin);
        const publicAuth=createClient(url,anonKey,{auth:{persistSession:false,autoRefreshToken:false}});
        const {error:otpError}=await publicAuth.auth.signInWithOtp({
          email,
          options:{emailRedirectTo:STAFF_INVITE_REDIRECT_URL,shouldCreateUser:false}
        });
        if(otpError) {
          console.error("SIFA existing-account invitation email failed:",otpError.message);
          return response(502,{error:"The staff invitation was saved as pending, but the sign-in email could not be sent. Check the Magic Link email settings and resend the invitation."},origin);
        }
        invitationMethod="existing_account_sign_in_link";
      }

      const auditAction=invitationSent
        ? "staff_invited"
        : saved.active===false
          ? "staff_access_deactivated"
          : prior?.active===false
            ? "staff_access_reactivated"
            : "staff_access_updated";
      const auditSaved=await audit(
        auditAction,
        "staff_role",
        targetUser.id,
        {email,full_name:fullName,role:saved.role,active:saved.active,invitation_pending:pendingInvitation,permissions:saved.permissions,position_title:saved.position_title},
        invitationSent?"Staff invitation sent by owner; access remains inactive until acceptance":"Staff access changed by owner"
      );
      const baseMessage=invitationSent
        ? "Invitation sent. The account is pending acceptance and has no SIFA staff access until the recipient confirms the invitation and completes setup."
        : pendingInvitation
          ? "Pending invitation updated. SIFA staff access remains inactive until the recipient accepts."
          : "Staff account settings updated successfully.";
      return response(200,{
        ok:true,
        invitation_sent:invitationSent,
        invitation_method:invitationMethod||null,
        audit_saved:auditSaved,
        message:auditSaved?baseMessage:baseMessage+" The activity record could not be saved; check the audit log.",
        item:{user_id:targetUser.id,email,full_name:fullName,role:saved.role,active:saved.active,invitation_pending:pendingInvitation,permissions:saved.permissions,position_title:saved.position_title}
      },origin);
    }

    // Approve a payment quote using the signed-in administrator.
    if (action === "approve_payment_quote") {
      if (!hasPermission("payments")) {
        return response(403, {
          error: "Payment approval permission required."
        }, origin);
      }

      const invoiceId = clean(body.invoice_id, 80);
      const currency = clean(body.payment_currency, 3);
      const method = clean(body.payment_method, 80);
      const note = clean(body.approval_note, 1001);
      const validUntil = clean(body.valid_until, 50);

      const amount = body.payable_amount;
      const rate = body.exchange_rate;

      const methods: Record<string, string> = {
        RWF: "Rwanda Mobile Money",
        TRY: "Ziraat Bank Transfer",
        USD: "Ziraat USD Bank Transfer"
      };

      if (
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(invoiceId) ||
        methods[currency] !== method ||
        typeof amount !== "number" ||
        !Number.isFinite(amount) ||
        amount <= 0 ||
        typeof rate !== "number" ||
        !Number.isFinite(rate) ||
        rate <= 0 ||
        note.length < 10 ||
        note.length > 1000 ||
        !validUntil ||
        Number.isNaN(Date.parse(validUntil))
      ) {
        return response(400, {
          error: "Provide a valid invoice, payment method, amount, exchange rate, expiry and approval note."
        }, origin);
      }

      const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";

      if (!anonKey) {
        return response(503, {
          error: "Authenticated approval service is not configured."
        }, origin);
      }

      // Use the administrator's JWT so auth.uid() is correct.
      const staffClient = createClient(url, anonKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false
        },
        global: {
          headers: {
            Authorization: `Bearer ${token}`
          }
        }
      });

      const { data: quoteId, error: quoteError } =
        await staffClient.rpc("sifa_approve_payment_quote", {
          p_invoice_id: invoiceId,
          p_payment_method: method,
          p_payment_currency: currency,
          p_payable_amount: amount,
          p_exchange_rate: rate,
          p_valid_until: validUntil,
          p_approval_note: note
        });

      if (quoteError) {
        console.error("Payment quote approval failed:", quoteError.message);

        return response(409, {
          error: "Quote approval was not completed. Check the invoice, amount, exchange rate, and existing approvals."
        }, origin);
      }


      return response(201, {
        ok: true,
        quote_id: quoteId,
        message: "Payment quote approved. No payment has been confirmed."
      }, origin);
    }

    if(action==="list_applications") {
      if(!hasPermission("admissions")) return response(403,{error:"Admissions permission required."},origin);
      const {data,error}=await admin.from("sifa_public_applications").select("id,application_ref,full_name,email,phone,country,program,status,payload,submitted_at,updated_at,decided_at,decision_reason,linked_user_id").order("submitted_at",{ascending:false}).limit(200);
      if(error) throw error; return response(200,{items:data},origin);
    }
    if(action==="list_application_documents") {
      if(!hasPermission("admissions")) return response(403,{error:"Admissions permission required."},origin);
      const id=clean(body.application_id,80);if(!id)return response(400,{error:"Application ID is required."},origin);
      const {data,error}=await admin.from("sifa_application_documents").select("id,original_filename,content_type,byte_size,uploaded_at").eq("public_application_id",id).order("uploaded_at",{ascending:false});if(error)throw error;return response(200,{items:data},origin);
    }
    if(action==="decide_application") {
      if(!hasPermission("admissions")) return response(403,{error:"Admissions permission required."},origin);
      const id=clean(body.id,80), status=clean(body.status,40), reason=clean(body.reason,2000);
      if(!id || !["Under Review","Needs Information","Accepted","Rejected"].includes(status)) return response(400,{error:"Invalid application decision."},origin);
      const expected=clean(body.expected_status,40);
      if(!["Submitted","Under Review","Needs Information","Accepted","Rejected"].includes(expected))return response(409,{error:"Refresh the application before changing its decision."},origin);
      const {data,error}=await admin.from("sifa_public_applications").update({status,decision_reason:reason||null,decided_by:userId,decided_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",id).eq("status",expected).select("id,application_ref,status,decided_at").maybeSingle();
      if(!error&&!data)return response(409,{error:"The application changed or was withdrawn. Refresh before deciding."},origin);
      if(error) throw error; await audit("application_decision","public_application",id,data,reason||null); return response(200,{ok:true,item:data},origin);
    }

    if (action === "list_receipts") {
      if (!hasPermission("finance")) {
        return response(403, {
          error: "Finance reviewer or administrator role required."
        }, origin);
      }

      const { data, error } = await admin
        .from("sifa_payment_receipts")
        .select(`
          id,
          invoice_id,
          student_user_id,
          storage_path,
          payment_method,
          claimed_amount,
          claimed_currency,
          transaction_reference,
          sender_full_name,
          sender_contact,
          sender_relationship,
          payment_quote_id,
          status,
          submitted_at
        `)
        .order("submitted_at", { ascending: false })
        .limit(200);

      if (error) throw error;

      return response(200, {
        items: data
      }, origin);
    }

    if (action === "get_receipt_url") {
  if (!hasPermission("finance")) {
    return response(403, {
      error: "Finance reviewer or administrator role required."
    }, origin);
  }

  const id = typeof body.id === "string"
    ? body.id.trim()
    : "";

  const uuidPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  if (!uuidPattern.test(id)) {
    return response(400, {
      error: "A valid receipt ID is required."
    }, origin);
  }

  const { data: receipt, error } = await admin
    .from("sifa_payment_receipts")
    .select("id,invoice_id,student_user_id,storage_path,submitted_at")
    .eq("id", id)
    .single();

  if (error || !receipt) {
    return response(404, {
      error: "Receipt not found or unavailable."
    }, origin);
  }

  const expectedPrefix =
    `payment-receipts/${receipt.student_user_id}/${receipt.invoice_id}/`;

  const path = receipt.storage_path;

  if (
    !uuidPattern.test(receipt.student_user_id) ||
    !uuidPattern.test(receipt.invoice_id) ||
    typeof path !== "string" ||
    path.length > 500 ||
    !path.startsWith(expectedPrefix) ||
    !/^[a-zA-Z0-9._-]+$/.test(
      path.slice(expectedPrefix.length)
    ) ||
    [".", ".."].includes(
      path.slice(expectedPrefix.length)
    )
  ) {
    return response(409, {
      error: "Receipt storage location requires verification."
    }, origin);
  }

  const { data: link, error: linkError } = await admin
    .storage
    .from("sifa-private-documents")
    .createSignedUrl(path, 60);

  if (linkError || !link?.signedUrl) {
    return response(503, {
      error: "Private receipt is temporarily unavailable."
    }, origin);
  }

  await audit(
    "payment_receipt_access",
    "payment_receipt",
    id,
    {
      invoice_id: receipt.invoice_id,
      submitted_at: receipt.submitted_at
    }
  );

  return response(200, {
    url: link.signedUrl,
    expires_in_seconds: 60
  }, origin);
}
    if(action==="review_receipt") {
      if(!hasPermission("finance")) return response(403,{error:"Finance permission required."},origin);
      const id=clean(body.id,80), status=clean(body.status,20), note=clean(body.note,2000);
      if(!id || !["approved","rejected"].includes(status)) return response(400,{error:"Invalid receipt decision."},origin);
      const {data:receipt,error:receiptError}=await admin.from("sifa_payment_receipts").select("id,invoice_id,status").eq("id",id).single(); if(receiptError) throw receiptError;
      if(receipt.status!=="pending_review") return response(409,{error:"This receipt has already been reviewed."},origin);
      const {data,error}=await admin.rpc("sifa_review_payment_receipt",{p_receipt_id:id,p_status:status,p_reviewer:userId,p_note:note||null});if(error)throw error;
      return response(200,{ok:true,item:data},origin);
    }
    if(action==="decide_scholarship") {
      if(!hasPermission("scholarships")) return response(403,{error:"Scholarship permission required."},origin);
      const id=clean(body.id,80), decision=clean(body.decision,20), percent=Number(body.monthly_discount_percent), reason=clean(body.reason,2000);
      if(!id || !["approved","rejected","withdrawn"].includes(decision) || !Number.isFinite(percent) || percent<0 || percent>100 || (decision!=="approved" && percent!==0)) return response(400,{error:"Invalid scholarship decision. Discounts apply to monthly fees only."},origin);
      const startsOn=clean(body.starts_on,10)||null, endsOn=clean(body.ends_on,10)||null;if(startsOn&&!/^\d{4}-\d{2}-\d{2}$/.test(startsOn)||endsOn&&!/^\d{4}-\d{2}-\d{2}$/.test(endsOn)||startsOn&&endsOn&&endsOn<startsOn)return response(400,{error:"Scholarship start/end dates are invalid."},origin);
      const {data,error}=await admin.from("sifa_scholarship_decisions").update({decision,monthly_discount_percent:percent,starts_on:startsOn,ends_on:endsOn,reason:reason||null,decided_by:userId,decided_at:new Date().toISOString()}).eq("id",id).select("id,decision,monthly_discount_percent,starts_on,ends_on,decided_at").single();
      if(error) throw error; await audit("scholarship_decision","scholarship",id,data,reason||null); return response(200,{ok:true,item:data},origin);
    }
    if(action==="create_certificate_invoice") {
      if(!hasPermission("finance")) return response(403,{error:"Finance permission required."},origin);
      const enrollmentId=clean(body.enrollment_id,80);if(!enrollmentId)return response(400,{error:"Enrollment ID is required."},origin);
      const {data:enrollment,error:eErr}=await admin.from("sifa_enrollments").select("id,status").eq("id",enrollmentId).single();if(eErr)throw eErr;if(enrollment.status!=="completed")return response(409,{error:"The certificate fee can only be invoiced after course completion."},origin);
      const {data:prior,error:priorErr}=await admin.from("sifa_fee_invoices").select("id,status").eq("enrollment_id",enrollmentId).eq("invoice_type","certificate_fee").not("status","eq","cancelled").limit(1).maybeSingle();if(priorErr)throw priorErr;if(prior)return response(409,{error:`A certificate fee invoice already exists (${prior.status}). Use that invoice rather than creating a duplicate.`},origin);
      const today=new Date().toISOString().slice(0,10);const {data,error}=await admin.from("sifa_fee_invoices").insert({enrollment_id:enrollmentId,period_start:today,period_end:today,invoice_type:"certificate_fee",currency:"RWF",base_amount:5000,discount_amount:0,due_date:today,status:"unpaid"}).select("id,enrollment_id,invoice_type,currency,base_amount,amount_due,due_date,status").single();if(error)throw error;await audit("certificate_fee_invoice_created","fee_invoice",data.id,data);return response(201,{ok:true,item:data},origin);
    }
    if(action==="issue_certificate") {
      if(!hasPermission("certificates")) return response(403,{error:"Certificate permission required."},origin);
      const enrollmentId=clean(body.enrollment_id,80), name=clean(body.student_display_name,160), program=clean(body.program,160), code=clean(body.certificate_code,80).toUpperCase();
      if(!enrollmentId||!name||!program||!/^SIFA-[A-Z0-9-]{6,70}$/.test(code)) return response(400,{error:"Provide a valid enrollment, student name, program, and SIFA certificate code."},origin);
      const {data:enrollment,error:eErr}=await admin.from("sifa_enrollments").select("id,status").eq("id",enrollmentId).single(); if(eErr) throw eErr;
      if(enrollment.status!=="completed") return response(409,{error:"Certificate can only be issued for a completed enrollment."},origin);
      const {data:fee,error:feeErr}=await admin.from("sifa_fee_invoices").select("id,status").eq("enrollment_id",enrollmentId).eq("invoice_type","certificate_fee").eq("status","paid").limit(1).maybeSingle();if(feeErr)throw feeErr;if(!fee)return response(409,{error:"The optional 5,000 RWF certificate fee must be paid and verified before issuing a certificate."},origin);
      const {data,error}=await admin.from("sifa_certificate_registry").insert({certificate_code:code,enrollment_id:enrollmentId,student_display_name:name,program,issued_by:userId}).select("certificate_code,student_display_name,program,issued_on,status").single();
      if(error) throw error; await audit("certificate_issued","certificate",null,data); return response(201,{ok:true,item:data},origin);
    }
    if(action==="list_certificates") {
      if(!hasPermission("certificates")) return response(403,{error:"Certificate permission required."},origin);
      const {data,error}=await admin.from("sifa_certificate_registry").select("id,certificate_code,student_display_name,program,issued_on,status,revoked_at,revocation_reason,created_at").order("created_at",{ascending:false}).limit(200);if(error)throw error;return response(200,{items:data},origin);
    }
    if(action==="revoke_certificate") {
      if(!hasPermission("certificates")) return response(403,{error:"Certificate permission required."},origin);
      const id=clean(body.id,80), reason=clean(body.reason,2000); if(!id||reason.length<5) return response(400,{error:"Certificate ID and a reason are required."},origin);
      const {data,error}=await admin.from("sifa_certificate_registry").update({status:"revoked",revoked_at:new Date().toISOString(),revocation_reason:reason}).eq("id",id).eq("status","active").select("id,certificate_code,status,revoked_at").single(); if(error) throw error;
      await audit("certificate_revoked","certificate",id,data,reason); return response(200,{ok:true,item:data},origin);
    }
    if(action==="link_application_user") {
      if(!hasPermission("admissions")) return response(403,{error:"Admissions permission required."},origin);
      const id=clean(body.id,80);if(!id)return response(400,{error:"Application ID is required."},origin);
      const {data:app,error:appErr}=await admin.from("sifa_public_applications").select("id,email,application_ref,status,linked_user_id").eq("id",id).single();if(appErr)throw appErr;
      let foundUser: {
  id: string;
  email?: string;
  email_confirmed_at?: string | null;
} | null = null;

for (let page = 1; page <= 10; page++) {
  const { data, error } = await admin.auth.admin.listUsers({
    page,
    perPage: 1000
  });

  if (error) throw error;

  foundUser = (data.users || []).find(
    (u: {
      id: string;
      email?: string;
      email_confirmed_at?: string | null;
    }) => (u.email || "").toLowerCase() === app.email.toLowerCase()
  ) || null;

  if (foundUser || (data.users || []).length < 1000) {
    break;
  }
}

      if(!foundUser)return response(404,{error:"No registered student account matches this application email yet. Ask the applicant to create and verify their Student Portal account, then retry."},origin);
      if(!foundUser.email_confirmed_at)return response(409,{error:"The matching Student Portal account has not verified its email address yet."},origin);
      const {data,error}=await admin.from("sifa_public_applications").update({linked_user_id:foundUser.id,updated_at:new Date().toISOString()}).eq("id",id).select("id,application_ref,email,linked_user_id").single();if(error)throw error;
      await audit("application_account_linked","public_application",id,{linked_user_id:foundUser.id});return response(200,{ok:true,item:data},origin);
    }
    if(action==="create_enrollment") {
      if(!hasPermission("students")) return response(403,{error:"Student management permission required."},origin);
      const id=clean(body.application_id,80), startDate=clean(body.start_date,10);if(!id||!/^\d{4}-\d{2}-\d{2}$/.test(startDate))return response(400,{error:"Application ID and valid start date are required."},origin);
      const {data:app,error:appErr}=await admin.from("sifa_public_applications").select("id,linked_user_id,program,status").eq("id",id).single();if(appErr)throw appErr;
      if(app.status!=="Accepted")return response(409,{error:"Only accepted applications can become enrollments."},origin);if(!app.linked_user_id)return response(409,{error:"Link the applicant's verified Student Portal account first."},origin);
      const {data:existing,error:existingErr}=await admin.from("sifa_enrollments").select("id").eq("public_application_id",id).maybeSingle();if(existingErr)throw existingErr;if(existing)return response(409,{error:"An enrollment already exists for this application."},origin);
      const start=new Date(`${startDate}T00:00:00Z`);const end=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+3,start.getUTCDate()-1));
      const {data,error}=await admin.from("sifa_enrollments").insert({student_user_id:app.linked_user_id,public_application_id:id,program:app.program,status:"pending_payment",start_date:startDate,end_date:end.toISOString().slice(0,10)}).select("id,student_user_id,public_application_id,program,status,start_date,end_date").single();if(error)throw error;
      await audit("enrollment_created","enrollment",data.id,data);return response(201,{ok:true,item:data},origin);
    }
    if(action==="get_enrollment_history") {
      if(!hasPermission("students") && !hasPermission("finance") && !hasPermission("certificates")) return response(403,{error:"Student, certificate or finance permission required."},origin);
      const id=clean(body.id,80);
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return response(400,{error:"Invalid enrollment ID."},origin);
      const {data:en,error:enErr}=await admin.from("sifa_enrollments").select("id").eq("id",id).maybeSingle();if(enErr)throw enErr;if(!en)return response(404,{error:"Enrollment not found."},origin);
      const canReadInvoices=hasPermission("finance");
      const {data:invoiceRows,error:invoiceErr}=canReadInvoices?await admin.from("sifa_fee_invoices").select("id,invoice_type,period_start,period_end,currency,base_amount,discount_amount,amount_due,due_date,status").eq("enrollment_id",id).order("period_start",{ascending:false}).order("id").limit(101):{data:[],error:null};if(invoiceErr)throw invoiceErr;
      const invoices=(invoiceRows||[]).slice(0,100);
      if(!hasPermission("students"))return response(200,{invoices:canReadInvoices?invoices:null,invoices_more:(invoiceRows||[]).length>100,activity:null},origin);
      const columns="id,actor_user_id,action,reason,created_at,after_data";
      const events=await admin.from("sifa_audit_log").select(columns).eq("entity_type","enrollment").eq("entity_id",id).order("created_at",{ascending:false}).limit(101);
      const invoiceEvents=invoices.length?await admin.from("sifa_audit_log").select(columns).eq("entity_type","fee_invoice").in("entity_id",invoices.map(i=>i.id)).in("action",["monthly_invoice_created","certificate_fee_invoice_created"]).order("created_at",{ascending:false}).limit(101):{data:[],error:null};
      if(events.error)throw events.error;if(invoiceEvents.error)throw invoiceEvents.error;
      const all=[...(events.data||[]),...(invoiceEvents.data||[])].sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));
      const recent=all.slice(0,100);const names=new Map<string,string>();
      const actors=[...new Set(recent.map(a=>a.actor_user_id).filter((x):x is string=>typeof x==="string"))].slice(0,10);
      await Promise.all(actors.map(async actor=>{try{const {data,error}=await admin.auth.admin.getUserById(actor);if(!error&&data.user){const name=String(data.user.user_metadata?.full_name||data.user.user_metadata?.name||"").trim();if(name)names.set(actor,name);}}catch{/* Actor UUID remains available. */}}));
      const activity=recent.map(a=>({action:a.action,reason:a.reason,created_at:a.created_at,actor_user_id:a.actor_user_id,actor_name:names.get(a.actor_user_id)||null,status:a.action==="enrollment_status_changed"?a.after_data?.status:null}));
      return response(200,{invoices:canReadInvoices?invoices:null,invoices_more:(invoiceRows||[]).length>100,activity,activity_more:all.length>100},origin);
    }
    if(action==="list_enrollments") {
      if(!hasPermission("students") && !hasPermission("finance") && !hasPermission("certificates")) return response(403,{error:"Student, certificate or finance permission required."},origin);
      let enrollmentQuery=admin.from("sifa_enrollments").select("id,student_user_id,public_application_id,application_id,program,status,start_date,end_date,created_at,classroom_access_authorized,classroom_access_authorized_at,access_exception_expires_at").order("created_at",{ascending:false}).limit(200);
      if(!hasPermission("students") && !hasPermission("finance") && hasPermission("certificates")) enrollmentQuery=enrollmentQuery.eq("status","completed");
      const {data,error}=await enrollmentQuery;if(error)throw error;
      const records=data||[];
      const publicIds=records.map(e=>e.public_application_id).filter(Boolean);
      const legacyIds=records.map(e=>e.application_id).filter(Boolean);
      const publicResult=publicIds.length?await admin.from("sifa_public_applications").select("id,full_name,email,linked_user_id").in("id",publicIds):{data:[],error:null};
      const legacyResult=legacyIds.length?await admin.from("applications").select("id,full_name,email,user_id").in("id",legacyIds):{data:[],error:null};
      if(publicResult.error||legacyResult.error) console.warn("Enrollment display identity lookup unavailable");
      const publicMap=new Map((publicResult.data||[]).map(a=>[a.id,a]));
      const legacyMap=new Map((legacyResult.data||[]).map(a=>[a.id,a]));
      return response(200,{items:records.map(e=>{const a=publicMap.get(e.public_application_id), b=legacyMap.get(e.application_id);const person=a?.linked_user_id===e.student_user_id?a:b?.user_id===e.student_user_id?b:null;return {...e,student_name:person?.full_name||null,student_email:person?.email||null};})},origin);
    }
    if(["grant_classroom_access","revoke_classroom_access","authorize_access_exception"].includes(action)) {
      if(!hasPermission("students")) return response(403,{error:"Student management permission required."},origin);
      const id=clean(body.id,80), reason=clean(body.reason,1000);
      const mode=action==="grant_classroom_access"?"grant":action==="revoke_classroom_access"?"revoke":"grace";
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)||reason.length<8) return response(400,{error:"Select an enrollment and provide a reason of at least 8 characters."},origin);
      let expiry:string|null=null;
      if(mode==="grace"){
        const raw=clean(body.expires_at,40), date=new Date(raw);
        if(!raw||Number.isNaN(date.getTime())||date<=new Date()||date>new Date(Date.now()+31*86400000))return response(400,{error:"Choose a future expiry within 31 days."},origin);
        expiry=date.toISOString();
      }
      const {data,error}=await admin.rpc("sifa_set_classroom_authorization",{p_enrollment_id:id,p_actor:userId,p_mode:mode,p_reason:reason,p_expires_at:expiry});
      if(error){console.error("Classroom authorization failed",error.code);return response(error.code==="P0001"?409:500,{error:error.code==="P0001"?error.message:"Classroom authorization could not be updated."},origin);}
      return response(200,{ok:true,item:data},origin);
    }
    if(action==="set_enrollment_status") {
      if(!hasPermission("students")) return response(403,{error:"Student management permission required."},origin);
      const id=clean(body.id,80), status=clean(body.status,30), reason=clean(body.reason,1000);if(!id||!["active","suspended","completed","withdrawn"].includes(status))return response(400,{error:"Invalid enrollment status."},origin);
      if(status==="active"){
        const today=new Date().toISOString().slice(0,10);
        const {data:paidInvoice,error:paidErr}=await admin.from("sifa_fee_invoices").select("id").eq("enrollment_id",id).eq("invoice_type","monthly_course").in("status",["paid","waived"]).lte("period_start",today).gte("period_end",today).limit(1).maybeSingle();if(paidErr)throw paidErr;
        if(!paidInvoice)return response(409,{error:"Activation requires a verified paid or valid waived monthly invoice for the current period. Use the separate time-limited administrator exception only when explicitly authorized."},origin);
      }
      const patch:Record<string,unknown>={status,updated_at:new Date().toISOString()};patch.access_exception_reason=null;patch.access_exception_approved_by=null;patch.access_exception_expires_at=null;if(status!=="active"){patch.classroom_access_authorized=false;patch.classroom_access_authorized_by=null;patch.classroom_access_authorized_at=null;patch.classroom_access_authorization_reason=null;}
      const {data,error}=await admin.from("sifa_enrollments").update(patch).eq("id",id).select("id,status,program").single();if(error)throw error;await audit("enrollment_status_changed","enrollment",id,data,reason||null);return response(200,{ok:true,item:data},origin);
    }
    if(action==="list_scholarships") {
      if(!hasPermission("scholarships")) return response(403,{error:"Scholarship permission required."},origin);
      const {data,error}=await admin.from("sifa_scholarship_decisions").select("id,public_application_id,application_id,decision,monthly_discount_percent,starts_on,ends_on,reason,created_at,decided_at").order("created_at",{ascending:false}).limit(200);

if (error) throw error;

type ScholarshipRecord = {
  public_application_id: string | null;
  [key: string]: unknown;
};

type ApplicationRecord = {
  id: string;
  [key: string]: unknown;
};

const scholarships = (data || []) as ScholarshipRecord[];

const ids = scholarships
  .map(x => x.public_application_id)
  .filter((id): id is string => Boolean(id));

let apps: ApplicationRecord[] = [];

if (ids.length) {
  const { data: applicationRows, error: applicationError } = await admin
    .from("sifa_public_applications")
    .select("id,application_ref,full_name,email,program,status,payload")
    .in("id", ids);

  if (applicationError) throw applicationError;

  apps = (applicationRows || []) as ApplicationRecord[];
}

const byId = new Map(apps.map(a => [a.id, a]));

return response(
  200,
  {
    items: scholarships.map(x => ({
      ...x,
      applicant: byId.get(x.public_application_id || "") || null
    }))
  },
  origin
);

    }
    if(action==="create_monthly_invoice") {
      if(!hasPermission("finance")) return response(403,{error:"Finance permission required."},origin);
      const enrollmentId=clean(body.enrollment_id,80), periodStart=clean(body.period_start,10), currency=clean(body.currency,3), amount=Number(body.base_amount);
      if(!enrollmentId||!/^\d{4}-\d{2}-01$/.test(periodStart)||! ["RWF","TRY","USD"].includes(currency)||!Number.isFinite(amount)||amount<=0) return response(400,{error:"Provide a valid enrollment, first-of-month period start, currency, and positive amount."},origin);
      const start=new Date(`${periodStart}T00:00:00Z`);const end=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,0));const periodEnd=end.toISOString().slice(0,10);
      const {data:enrollment,error:eErr}=await admin.from("sifa_enrollments").select("id,status,start_date,end_date").eq("id",enrollmentId).single();if(eErr)throw eErr;if(!["active","suspended","pending_payment"].includes(enrollment.status))return response(409,{error:"Enrollment is not eligible for a monthly invoice."},origin);if(enrollment.start_date&&periodEnd<enrollment.start_date||enrollment.end_date&&periodStart>enrollment.end_date)return response(400,{error:"The invoice month must overlap the enrollment dates."},origin);
      const dueDate=periodStart;
      const {data:enr,error:enrErr}=await admin.from("sifa_enrollments").select("public_application_id,application_id").eq("id",enrollmentId).single();if(enrErr)throw enrErr;
      let discountPercent=0;const appField=enr.public_application_id?"public_application_id":"application_id";const appId=enr.public_application_id||enr.application_id;
      if(appId){const {data:sch,error:schErr}=await admin.from("sifa_scholarship_decisions").select("monthly_discount_percent,starts_on,ends_on").eq(appField,appId).eq("decision","approved").order("decided_at",{ascending:false}).limit(1).maybeSingle();if(schErr)throw schErr;if(sch&&(!sch.starts_on||sch.starts_on<=(enrollment.start_date>periodStart?enrollment.start_date:periodStart))&&(!sch.ends_on||sch.ends_on>=(enrollment.end_date<periodEnd?enrollment.end_date:periodEnd)))discountPercent=Number(sch.monthly_discount_percent)||0;}
      const discount=Math.round(amount*discountPercent)/100;
      const {data,error}=await admin.from("sifa_fee_invoices").insert({enrollment_id:enrollmentId,period_start:periodStart,period_end:periodEnd,currency,base_amount:amount,discount_amount:discount,due_date:dueDate,status:discount>=amount?"waived":"unpaid"}).select("id,enrollment_id,period_start,period_end,invoice_type,currency,base_amount,discount_amount,amount_due,due_date,status").single();
      if(error)throw error;await audit("monthly_invoice_created","fee_invoice",data.id,data);return response(201,{ok:true,item:data},origin);
    }
    if(action==="get_document_url") {
      if(!hasPermission("admissions")) return response(403,{error:"Admissions permission required."},origin);
      const id=clean(body.id,80);if(!id)return response(400,{error:"Document ID is required."},origin);
      const {data:doc,error}=await admin.from("sifa_application_documents").select("id,storage_bucket,storage_path,original_filename,content_type,byte_size,public_application_id,existing_application_id").eq("id",id).single();if(error)throw error;
      const {data:app,error:appError}=doc.public_application_id?await admin.from("sifa_public_applications").select("status").eq("id",doc.public_application_id).single():{data:null,error:null};if(appError)throw appError;
      const {data:link,error:linkError}=await admin.storage.from(doc.storage_bucket).createSignedUrl(doc.storage_path,60,{download:doc.original_filename});if(linkError)throw linkError;
      await audit("application_document_access","application_document",id,{filename:doc.original_filename,application_id:doc.public_application_id});return response(200,{url:link.signedUrl,filename:doc.original_filename,content_type:doc.content_type,application_status:app?.status??null,expires_in_seconds:60},origin);
    }
    return response(400,{error:"Unknown action."},origin);
  } catch(err) {
    console.error("SIFA staff action failed",{action,code:(err as {code?:string})?.code,message:err instanceof Error?err.message:"unknown"});
    return response(500,{error:"The requested operation could not be completed. Check the workflow schema and staff permissions."},origin);
  }
});
