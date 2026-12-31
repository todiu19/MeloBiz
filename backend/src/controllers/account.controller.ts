import type { Request, Response } from "express";
import {
  ConflictError,
  createLocation,
  getAccountOverview,
  listLocations,
  updateBusiness,
  updateProfile,
} from "../services/account.service.js";
import {
  validateCreateLocation,
  validateUpdateBusiness,
  validateUpdateProfile,
} from "../validators/account.validator.js";

export async function getAccountOverviewController(
  request: Request,
  response: Response,
) {
  const overview = await getAccountOverview(request.authUser!);
  response.json({
    success: true,
    data: overview,
  });
}

export async function updateProfileController(
  request: Request,
  response: Response,
) {
  const input = validateUpdateProfile(request.body);
  if (!input) {
    response.status(400).json({
      success: false,
      message: "Vui lòng nhập họ tên và số điện thoại hợp lệ.",
    });
    return;
  }

  const user = await updateProfile(request.authUser!.id, input);
  response.json({
    success: true,
    message: "Đã cập nhật thông tin cá nhân.",
    data: { user },
  });
}

export async function updateBusinessController(
  request: Request,
  response: Response,
) {
  const authUser = request.authUser!;
  if (authUser.role !== "owner" && authUser.role !== "admin") {
    response.status(403).json({
      success: false,
      message: "Chỉ chủ doanh nghiệp hoặc quản trị viên mới có thể chỉnh sửa thông tin này.",
    });
    return;
  }

  const input = validateUpdateBusiness(request.body);
  if (!input) {
    response.status(400).json({
      success: false,
      message: "Vui lòng kiểm tra lại thông tin doanh nghiệp (tên, email, mã số thuế).",
    });
    return;
  }

  try {
    const business = await updateBusiness(authUser.businessId, input);
    response.json({
      success: true,
      message: "Đã cập nhật thông tin doanh nghiệp.",
      data: { business },
    });
  } catch (error) {
    if (error instanceof ConflictError) {
      response.status(409).json({ success: false, message: error.message });
      return;
    }
    throw error;
  }
}

export async function listLocationsController(
  request: Request,
  response: Response,
) {
  const locations = await listLocations(request.authUser!.businessId);
  response.json({
    success: true,
    data: locations,
  });
}

export async function createLocationController(
  request: Request,
  response: Response,
) {
  const authUser = request.authUser!;
  if (!["owner", "admin", "manager"].includes(authUser.role)) {
    response.status(403).json({
      success: false,
      message: "Bạn không có quyền thêm điểm phát mới.",
    });
    return;
  }

  const input = validateCreateLocation(request.body);
  if (!input) {
    response.status(400).json({
      success: false,
      message: "Vui lòng nhập đầy đủ tên điểm phát, địa chỉ và thành phố.",
    });
    return;
  }

  try {
    const location = await createLocation(authUser.businessId, input);
    response.status(201).json({
      success: true,
      message: "Đã thêm điểm phát mới.",
      data: location,
    });
  } catch (error) {
    if (error instanceof ConflictError) {
      response.status(409).json({ success: false, message: error.message });
      return;
    }
    throw error;
  }
}
