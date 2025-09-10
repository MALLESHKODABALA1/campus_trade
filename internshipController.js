const Internship = require('../models/internship');
const ErrorResponse = require('../utils/errorResponse');
const asyncHandler = require('../middleware/async');
const path = require('path');

// @desc    Get all internships
// @route   GET /api/internships
// @access  Public
exports.getInternships = asyncHandler(async (req, res, next) => {
  // Advanced filtering, sorting, pagination
  let query;

  // Copy req.query
  const reqQuery = { ...req.query };

  // Fields to exclude
  const removeFields = ['select', 'sort', 'page', 'limit', 'search'];

  // Remove fields from query
  removeFields.forEach(param => delete reqQuery[param]);

  // Create query string
  let queryStr = JSON.stringify(reqQuery);

  // Create operators ($gt, $gte, etc)
  queryStr = queryStr.replace(/\b(gt|gte|lt|lte|in)\b/g, match => `$${match}`);

  // Base query
  query = Internship.find(JSON.parse(queryStr)).populate('company', 'name logo');

  // Search functionality
  if (req.query.search) {
    const searchQuery = {
      $or: [
        { title: { $regex: req.query.search, $options: 'i' } },
        { description: { $regex: req.query.search, $options: 'i' } },
        { skillsRequired: { $regex: req.query.search, $options: 'i' } },
        { 'company.name': { $regex: req.query.search, $options: 'i' } }
      ]
    };
    query = query.find(searchQuery);
  }

  // Select fields
  if (req.query.select) {
    const fields = req.query.select.split(',').join(' ');
    query = query.select(fields);
  }

  // Sort
  if (req.query.sort) {
    const sortBy = req.query.sort.split(',').join(' ');
    query = query.sort(sortBy);
  } else {
    query = query.sort('-createdAt'); // Default sort by newest
  }

  // Pagination
  const page = parseInt(req.query.page, 10) || 1;
  const limit = parseInt(req.query.limit, 10) || 10;
  const startIndex = (page - 1) * limit;
  const endIndex = page * limit;
  const total = await Internship.countDocuments();

  query = query.skip(startIndex).limit(limit);

  // Executing query
  const internships = await query;

  // Pagination result
  const pagination = {};

  if (endIndex < total) {
    pagination.next = {
      page: page + 1,
      limit
    };
  }

  if (startIndex > 0) {
    pagination.prev = {
      page: page - 1,
      limit
    };
  }

  res.status(200).json({
    success: true,
    count: internships.length,
    pagination,
    data: internships
  });
});

// @desc    Get single internship
// @route   GET /api/internships/:id
// @access  Public
exports.getInternship = asyncHandler(async (req, res, next) => {
  const internship = await Internship.findById(req.params.id)
    .populate('company', 'name website logo')
    .populate('applicants.user', 'name email resume');

  if (!internship) {
    return next(
      new ErrorResponse(`Internship not found with id of ${req.params.id}`, 404)
    );
  }

  res.status(200).json({
    success: true,
    data: internship
  });
});

// @desc    Create new internship
// @route   POST /api/internships
// @access  Private (Company/Admin)
exports.createInternship = asyncHandler(async (req, res, next) => {
  // Add company to req.body
  req.body.company = req.user.id;

  // Validate application deadline is in the future
  if (new Date(req.body.applicationDeadline) < new Date()) {
    return next(new ErrorResponse('Application deadline must be in the future', 400));
  }

  const internship = await Internship.create(req.body);

  res.status(201).json({
    success: true,
    data: internship
  });
});

// @desc    Update internship
// @route   PUT /api/internships/:id
// @access  Private (Company/Admin)
exports.updateInternship = asyncHandler(async (req, res, next) => {
  let internship = await Internship.findById(req.params.id);

  if (!internship) {
    return next(
      new ErrorResponse(`Internship not found with id of ${req.params.id}`, 404)
    );
  }

  // Make sure user is internship owner or admin
  if (internship.company.toString() !== req.user.id && req.user.role !== 'admin') {
    return next(
      new ErrorResponse(
        `User ${req.user.id} is not authorized to update this internship`,
        401
      )
    );
  }

  // Prevent changing deadline to past date
  if (req.body.applicationDeadline && new Date(req.body.applicationDeadline) < new Date()) {
    return next(new ErrorResponse('Application deadline must be in the future', 400));
  }

  internship = await Internship.findByIdAndUpdate(req.params.id, req.body, {
    new: true,
    runValidators: true
  });

  res.status(200).json({
    success: true,
    data: internship
  });
});

// @desc    Delete internship
// @route   DELETE /api/internships/:id
// @access  Private (Company/Admin)
exports.deleteInternship = asyncHandler(async (req, res, next) => {
  const internship = await Internship.findById(req.params.id);

  if (!internship) {
    return next(
      new ErrorResponse(`Internship not found with id of ${req.params.id}`, 404)
    );
  }

  // Make sure user is internship owner or admin
  if (internship.company.toString() !== req.user.id && req.user.role !== 'admin') {
    return next(
      new ErrorResponse(
        `User ${req.user.id} is not authorized to delete this internship`,
        401
      )
    );
  }

  await internship.remove();

  res.status(200).json({
    success: true,
    data: {}
  });
});

// @desc    Apply for internship
// @route   POST /api/internships/:id/apply
// @access  Private (Student)
exports.applyForInternship = asyncHandler(async (req, res, next) => {
  const internship = await Internship.findById(req.params.id);

  if (!internship) {
    return next(
      new ErrorResponse(`Internship not found with id of ${req.params.id}`, 404)
    );
  }

  // Check if application deadline has passed
  if (new Date() > new Date(internship.applicationDeadline)) {
    return next(new ErrorResponse('Application deadline has passed', 400));
  }

  // Check if user has already applied
  const existingApplication = internship.applicants.find(
    applicant => applicant.user.toString() === req.user.id
  );

  if (existingApplication) {
    return next(new ErrorResponse('You have already applied for this internship', 400));
  }

  // Add application
  internship.applicants.push({
    user: req.user.id,
    applicationDate: Date.now(),
    status: 'pending',
    resume: req.body.resume // URL to student's resume
  });

  await internship.save();

  res.status(200).json({
    success: true,
    data: internship
  });
});

// @desc    Withdraw application
// @route   DELETE /api/internships/:id/apply
// @access  Private (Student)
exports.withdrawApplication = asyncHandler(async (req, res, next) => {
  const internship = await Internship.findById(req.params.id);

  if (!internship) {
    return next(
      new ErrorResponse(`Internship not found with id of ${req.params.id}`, 404)
    );
  }

  // Find application index
  const applicationIndex = internship.applicants.findIndex(
    applicant => applicant.user.toString() === req.user.id
  );

  if (applicationIndex === -1) {
    return next(new ErrorResponse('You have not applied for this internship', 400));
  }

  // Remove application
  internship.applicants.splice(applicationIndex, 1);
  await internship.save();

  res.status(200).json({
    success: true,
    data: internship
  });
});

// @desc    Update application status (Company/Admin only)
// @route   PUT /api/internships/:id/status/:applicantId
// @access  Private (Company/Admin)
exports.updateApplicationStatus = asyncHandler(async (req, res, next) => {
  const internship = await Internship.findById(req.params.id);

  if (!internship) {
    return next(
      new ErrorResponse(`Internship not found with id of ${req.params.id}`, 404)
    );
  }

  // Make sure user is internship owner or admin
  if (internship.company.toString() !== req.user.id && req.user.role !== 'admin') {
    return next(
      new ErrorResponse(
        `User ${req.user.id} is not authorized to update this internship`,
        401
      )
    );
  }

  // Find application
  const application = internship.applicants.find(
    applicant => applicant._id.toString() === req.params.applicantId
  );

  if (!application) {
    return next(
      new ErrorResponse(`Application not found with id of ${req.params.applicantId}`, 404)
    );
  }

  // Update status
  application.status = req.body.status;
  application.updatedAt = Date.now();

  if (req.body.feedback) {
    application.feedback = req.body.feedback;
  }

  await internship.save();

  res.status(200).json({
    success: true,
    data: internship
  });
});

// @desc    Upload internship logo
// @route   PUT /api/internships/:id/logo
// @access  Private (Company/Admin)
exports.uploadInternshipLogo = asyncHandler(async (req, res, next) => {
  const internship = await Internship.findById(req.params.id);

  if (!internship) {
    return next(
      new ErrorResponse(`Internship not found with id of ${req.params.id}`, 404)
    );
  }

  // Make sure user is internship owner or admin
  if (internship.company.toString() !== req.user.id && req.user.role !== 'admin') {
    return next(
      new ErrorResponse(
        `User ${req.user.id} is not authorized to update this internship`,
        401
      )
    );
  }

  if (!req.files) {
    return next(new ErrorResponse(`Please upload a file`, 400));
  }

  const file = req.files.file;

  // Make sure the image is a photo
  if (!file.mimetype.startsWith('image')) {
    return next(new ErrorResponse(`Please upload an image file`, 400));
  }

  // Check filesize
  if (file.size > process.env.MAX_FILE_UPLOAD) {
    return next(
      new ErrorResponse(
        `Please upload an image less than ${process.env.MAX_FILE_UPLOAD}`,
        400
      )
    );
  }

  // Create custom filename
  file.name = `logo_${internship._id}${path.parse(file.name).ext}`;

  file.mv(`${process.env.FILE_UPLOAD_PATH}/internships/${file.name}`, async err => {
    if (err) {
      console.error(err);
      return next(new ErrorResponse(`Problem with file upload`, 500));
    }

    await Internship.findByIdAndUpdate(req.params.id, { logo: file.name });

    res.status(200).json({
      success: true,
      data: file.name
    });
  });
});

// @desc    Get internships by company
// @route   GET /api/internships/company/:companyId
// @access  Public
exports.getInternshipsByCompany = asyncHandler(async (req, res, next) => {
  const internships = await Internship.find({ company: req.params.companyId })
    .sort('-createdAt')
    .populate('company', 'name logo');

  res.status(200).json({
    success: true,
    count: internships.length,
    data: internships
  });
});

// @desc    Get current user's applications
// @route   GET /api/internships/myapplications
// @access  Private (Student)
exports.getMyApplications = asyncHandler(async (req, res, next) => {
  const internships = await Internship.find({ 'applicants.user': req.user.id })
    .populate('company', 'name logo');

  res.status(200).json({
    success: true,
    count: internships.length,
    data: internships
  });
});