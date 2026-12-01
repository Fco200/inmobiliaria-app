'use strict';

const User = require('./user.model');
const Role = require('./role.model');
const Permission = require('./permission.model');
const Setting = require('./setting.model');
const Config = require('./config.model');
const Client = require('./client.model');
const Property = require('./property.model');
const Inventory = require('./inventory.model');
const Business = require('./business.model');
const BusinessStage = require('./businessStage.model');
const BusinessNote = require('./businessNote.model');
const Appointment = require('./appointment.model');
const Task = require('./task.model');
const Goal = require('./goal.model');
const ProspectingActivity = require('./prospectingActivity.model');
const Expense = require('./expense.model');
const Ticket = require('./ticket.model');
const Document = require('./document.model');
const Notification = require('./notification.model');
const ActivityLog = require('./activityLog.model');
const AuditLog = require('./auditLog.model');
const Session = require('./session.model');
const Interaction = require('./interaction.model');
const Chat = require('./chat.model');
const Announcement = require('./announcement.model');
const Meeting = require('./meeting.model');
const UserRequest = require('./userRequest.model');
const Newsletter = require('./newsletter.model');
const SharedFormat = require('./sharedFormat.model');
const Campaign = require('./campaign.model');
const CampaignRecipient = require('./campaignRecipient.model');
const PushSubscription = require('./pushSubscription.model');
const Appraisal = require('./appraisal.model');
const Survey = require('./survey.model');

module.exports = {
  User,
  Role,
  Permission,
  Setting,
  Config,
  Client,
  Property,
  Inventory,
  Business,
  BusinessStage,
  BusinessNote,
  Appointment,
  Task,
  Goal,
  ProspectingActivity,
  Expense,
  Ticket,
  Document,
  Notification,
  ActivityLog,
  AuditLog,
  Session,
  Interaction,
  Chat,
  Announcement,
  Meeting,
  UserRequest,
  Newsletter,
  SharedFormat,
  Campaign,
  CampaignRecipient,
  PushSubscription,
  Appraisal,
  Survey,
};
