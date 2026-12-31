import * as accountRepository from "../data/account.repository.js";
import * as userRepository from "../data/user.repository.js";
import type {
  CreateLocationDto,
  UpdateBusinessDto,
  UpdateProfileDto,
} from "../domain/dto/account.dto.js";
import type { User } from "../domain/model/user.js";
import { toPublicUser } from "./auth.service.js";

export const ConflictError = accountRepository.ConflictError;

export async function getAccountOverview(user: User) {
  const [business, locations, licenses, subscriptions] = await Promise.all([
    accountRepository.findBusinessById(user.businessId),
    accountRepository.listBusinessLocations(user.businessId),
    accountRepository.listBusinessLicenses(user.businessId),
    accountRepository.listBusinessSubscriptions(user.businessId),
  ]);

  return {
    user: await toPublicUser(user),
    business: business ?? null,
    locations,
    licenses,
    subscriptions,
  };
}

export async function updateProfile(userId: string, input: UpdateProfileDto) {
  await accountRepository.updateUserProfile(userId, input);
  const updated = await userRepository.findUserById(userId);
  return updated ? toPublicUser(updated) : undefined;
}

export function updateBusiness(businessId: string, input: UpdateBusinessDto) {
  return accountRepository.updateBusiness(businessId, input);
}

export function listLocations(businessId: string) {
  return accountRepository.listBusinessLocations(businessId);
}

export function createLocation(businessId: string, input: CreateLocationDto) {
  return accountRepository.createBusinessLocation(businessId, input);
}
